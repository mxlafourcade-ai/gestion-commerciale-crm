import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { sansAuthentification: true, ia: { proposer: async () => { throw new Error("non utilisé"); } } });
const post = (url: string, payload: unknown = {}) => app.inject({ method: "POST", url, payload: payload as object });
const get = (url: string) => app.inject({ method: "GET", url });
let depotId = "";
let depot2 = "";
let ecran = "";
let cable = "";
let service = "";
let clientId = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await prisma.depot.deleteMany({ where: { code: { not: "PRINCIPAL" } } });
  await app.ready();
  depotId = (await get("/api/depots")).json().find((d: { code: string }) => d.code === "PRINCIPAL").id;
  depot2 = (await post("/api/depots", { code: "niort", libelle: "Dépôt Niort" })).json().id;
  clientId = (await post("/api/clients", { code: "CL00002", raisonSociale: "ACNO", siren: "380499509" })).json().id;
  ecran = (await post("/api/articles", { code: "ECR-0001", designation: "Écran Dell P2726HE", prixAchatHT: 190.4, prixVenteHT: 249, suiviSerie: true, garantieMois: 36 })).json().id;
  cable = (await post("/api/articles", { code: "ACC-0001", designation: "Câble HDMI 2 m", prixAchatHT: 4, prixVenteHT: 12 })).json().id;
  service = (await post("/api/articles", { code: "PRE-0001", designation: "Installation", type: "SERVICE", unite: "H", prixVenteHT: 65 })).json().id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("API stock et préparation", () => {
  it("réceptionne avec numéros de série et refuse les incohérences", async () => {
    expect((await post("/api/stock/receptions", { depotId, lignes: [{ articleId: ecran, quantite: 2, numerosSerie: ["SN1"] }] })).statusCode).toBe(400);
    expect((await post("/api/stock/receptions", { depotId, lignes: [{ articleId: service, quantite: 1 }] })).statusCode).toBe(400);
    const r = await post("/api/stock/receptions", { depotId, reference: "BL DELL 7400017150697", lignes: [{ articleId: ecran, quantite: 3, prixUnitaireHT: 190.4, numerosSerie: ["sn1", "SN2", "SN3"] }, { articleId: cable, quantite: 10, prixUnitaireHT: 4 }] });
    expect(r.statusCode).toBe(201);
    expect((await post("/api/stock/receptions", { depotId, lignes: [{ articleId: ecran, quantite: 1, numerosSerie: ["SN2"] }] })).json().message).toMatch(/déjà en stock/);
    const stock = (await get("/api/stock")).json();
    expect(stock.find((s: { id: string }) => s.id === ecran)).toMatchObject({ enStock: 3, disponible: 3, coutMoyen: 190.4, valeur: 571.2 });
    expect(stock.find((s: { id: string }) => s.id === service)).toBeUndefined();
  });

  it("refuse un dépôt en double", async () => {
    const r = await post("/api/depots", { code: "NIORT", libelle: "Doublon" });
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toBe("Un dépôt avec ce code existe déjà.");
  });

  it("inventorie, transfère et refuse un stock négatif", async () => {
    expect((await post("/api/stock/inventaire", { depotId, articleId: cable, quantiteComptee: 9 })).json().ecart).toBe(-1);
    expect((await post("/api/stock/inventaire", { depotId, articleId: ecran, quantiteComptee: 2 })).statusCode).toBe(400);
    expect((await post("/api/stock/transferts", { depotSourceId: depotId, depotDestinationId: depot2, lignes: [{ articleId: ecran, quantite: 1, numerosSerie: ["SN3"] }] })).statusCode).toBe(201);
    const fiche = (await get(`/api/stock/articles/${ecran}`)).json();
    expect(fiche.parDepot.map((d: { code: string; quantite: number }) => [d.code, d.quantite])).toEqual([["NIORT", 1], ["PRINCIPAL", 2]]);
    const s = await post("/api/stock/sorties", { depotId, commentaire: "Câble abîmé", lignes: [{ articleId: cable, quantite: 50 }] });
    expect(s.statusCode).toBe(409);
    expect(s.json().message).toMatch(/Stock insuffisant .* 9 en stock/);
  });

  let commandeId = "";
  let prepId = "";
  it("prépare une commande : réserve, ordre, sortie avec numéros de série, garantie", async () => {
    const devis = (await post("/api/pieces", { type: "DEVIS", clientId, lignes: [{ articleId: ecran, designation: "Écran", quantite: 2, prixUnitaireHT: 249 }, { articleId: cable, designation: "Câble", quantite: 4, prixUnitaireHT: 12 }, { articleId: service, designation: "Installation", quantite: 1, prixUnitaireHT: 65 }] })).json();
    commandeId = (await post(`/api/pieces/${devis.id}/transformer`)).json().id;
    expect((await get("/api/stock")).json().find((s: { id: string }) => s.id === ecran)).toMatchObject({ enStock: 3, reserve: 2, disponible: 1 });
    expect((await post(`/api/pieces/${commandeId}/statut`, { statut: "PREPAREE" })).statusCode).toBe(409);

    const prep = await post(`/api/pieces/${commandeId}/preparations`, { depotId });
    expect(prep.statusCode).toBe(201);
    prepId = prep.json().id;
    expect(prep.json().numero).toBe(`PREP-${new Date().getFullYear()}-00001`);
    expect(prep.json().lignes.map((l: { article: { code: string }; quantiteDemandee: number }) => [l.article.code, l.quantiteDemandee])).toEqual([["ECR-0001", 2], ["ACC-0001", 4]]);
    expect((await post(`/api/pieces/${commandeId}/preparations`, { depotId })).statusCode).toBe(409);
    expect((await app.inject({ method: "PUT", url: `/api/pieces/${commandeId}`, payload: { objet: "x" } })).statusCode).toBe(409);

    const detail = (await get(`/api/preparations/${prepId}`)).json();
    expect(detail.lignes[0]).toMatchObject({ enStock: 2, seriesDisponibles: ["SN1", "SN2"] });
    const [lEcran, lCable] = detail.lignes;
    expect((await post(`/api/preparations/${prepId}/valider`, { lignes: [{ id: lEcran.id, quantitePreparee: 1, numerosSerie: ["SN3"] }] })).json().message).toMatch(/SN3.*pas en stock dans ce dépôt/);
    // préparation partielle : 1 écran sur 2, tous les câbles
    const v = await post(`/api/preparations/${prepId}/valider`, { lignes: [{ id: lEcran.id, quantitePreparee: 1, numerosSerie: ["sn1"] }, { id: lCable.id, quantitePreparee: 4 }] });
    expect(v.statusCode).toBe(200);
    expect(v.json().statut).toBe("VALIDEE");
    expect((await get(`/api/pieces/${commandeId}`)).json().statut).toBe("EN_COURS");
    const sn1 = (await get("/api/series?q=sn1")).json()[0];
    expect(sn1).toMatchObject({ statut: "LIVRE", client: { raisonSociale: "ACNO" }, depotId: null });
    const fin = new Date(sn1.finGarantie);
    expect(fin.getFullYear() - new Date(sn1.dateSortie).getFullYear()).toBe(3);
    expect((await get("/api/stock")).json().find((s: { id: string }) => s.id === cable)).toMatchObject({ enStock: 5, reserve: 0 });
  });

  it("prépare le reste puis la commande passe en préparée", async () => {
    const prep2 = (await post(`/api/pieces/${commandeId}/preparations`, { depotId })).json();
    expect(prep2.lignes).toHaveLength(1);
    const v = await post(`/api/preparations/${prep2.id}/valider`, { lignes: [{ id: prep2.lignes[0].id, quantitePreparee: 1, numerosSerie: ["SN2"] }] });
    expect(v.statusCode).toBe(200);
    expect((await get(`/api/pieces/${commandeId}`)).json().statut).toBe("PREPAREE");
    expect((await post(`/api/pieces/${commandeId}/preparations`, { depotId })).statusCode).toBe(409);
    expect((await post(`/api/pieces/${commandeId}/statut`, { statut: "LIVREE" })).json().statut).toBe("LIVREE");
  });

  it("reprend un matériel en retour client et refuse de modifier un mouvement", async () => {
    expect((await post("/api/stock/receptions", { depotId, lignes: [{ articleId: ecran, quantite: 1, numerosSerie: ["SN1"] }] })).statusCode).toBe(409);
    expect((await post("/api/stock/retours", { depotId, reference: "Retour ACNO", lignes: [{ articleId: ecran, quantite: 1, numerosSerie: ["SN1"] }] })).statusCode).toBe(201);
    expect((await get("/api/series?q=SN1")).json()[0]).toMatchObject({ statut: "EN_STOCK", client: null, finGarantie: null });
    await expect(prisma.$executeRawUnsafe(`UPDATE "MouvementStock" SET "quantite" = 100`)).rejects.toThrow(/ni modifié ni supprimé/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "MouvementStock"`)).rejects.toThrow(/ni modifié ni supprimé/);
  });

  it("garde un journal d'audit intègre", async () => {
    const lignes = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(verifierChaine(lignes.map((l) => ({ ...l, horodatage: l.horodatage.toISOString(), avant: l.avant ?? undefined, apres: l.apres ?? undefined })))).toBe(-1);
  });
});
