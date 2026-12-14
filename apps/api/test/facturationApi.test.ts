import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { sansAuthentification: true, ia: { proposer: async () => { throw new Error("non utilisé"); } } });
const post = (url: string, payload: unknown = {}) => app.inject({ method: "POST", url, payload: payload as object });
const get = (url: string) => app.inject({ method: "GET", url });
const annee = new Date().getFullYear();
let clientId = "";
let autreClient = "";
let commandeId = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  clientId = (await post("/api/clients", { code: "CL00003", raisonSociale: "SOCIETE FORMAGE PLASTIQUE", siren: "627220254", adresse: "2 avenue Suzanne Lenglen", codePostal: "79200", ville: "Châtillon-sur-Thouet", conditionsPaiement: "45 jours fin de mois" })).json().id;
  autreClient = (await post("/api/clients", { code: "CL00002", raisonSociale: "ACNO", siren: "380499509" })).json().id;
  const ecran = (await post("/api/articles", { code: "ECR-0001", designation: "Écran Dell P2726HE", prixAchatHT: 190.4, prixVenteHT: 249 })).json().id;
  const install = (await post("/api/articles", { code: "PRE-0001", designation: "Installation", type: "SERVICE", unite: "H", prixVenteHT: 65 })).json().id;
  const devis = (await post("/api/pieces", { type: "DEVIS", clientId, lignes: [{ articleId: ecran, designation: "Écran", quantite: 2, prixUnitaireHT: 249, remisePct: 5, ecoParticipationHT: 2.13 }, { articleId: install, designation: "Installation", quantite: 1.5, prixUnitaireHT: 65 }] })).json();
  commandeId = (await post(`/api/pieces/${devis.id}/transformer`)).json().id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("API factures, avoirs et règlements", () => {
  let factureId = "";
  it("facture une commande en brouillon, avec numéro provisoire", async () => {
    const r = await post(`/api/pieces/${commandeId}/facturer`);
    expect(r.statusCode).toBe(201);
    const f = r.json();
    factureId = f.id;
    expect(f).toMatchObject({ type: "FACTURE", statut: "BROUILLON", totalHT: 574.86, totalTTC: 689.83, adresseLivraison: "2 avenue Suzanne Lenglen, 79200 Châtillon-sur-Thouet", origine: { id: commandeId } });
    expect(f.numero).toMatch(/^PROV-/);
    expect((await post(`/api/pieces/${commandeId}/facturer`)).statusCode).toBe(409);
    expect((await app.inject({ method: "PUT", url: `/api/pieces/${factureId}`, payload: { referenceClient: "BC-12" } })).json().referenceClient).toBe("BC-12");
  });

  it("valide : numéro définitif, échéance, catégorie, empreinte ; puis plus rien ne bouge", async () => {
    const v = await post(`/api/pieces/${factureId}/valider`);
    expect(v.statusCode).toBe(200);
    const f = v.json();
    expect(f).toMatchObject({ numero: `FAC-${annee}-00001`, statut: "VALIDEE", categorieOperation: "MIXTE", solde: 689.83, etatPaiement: "NON_PAYEE" });
    expect(f.empreinte).toMatch(/^[0-9a-f]{64}$/);
    const ech = new Date(f.dateEcheance);
    const attendu = new Date(new Date(f.date).getTime() + 45 * 86400_000);
    expect([ech.getMonth(), ech.getDate()]).toEqual([attendu.getMonth(), new Date(attendu.getFullYear(), attendu.getMonth() + 1, 0).getDate()]);
    expect((await post(`/api/pieces/${factureId}/valider`)).statusCode).toBe(409);
    expect((await app.inject({ method: "PUT", url: `/api/pieces/${factureId}`, payload: { objet: "x" } })).statusCode).toBe(409);
    expect((await post(`/api/pieces/${factureId}/statut`, { statut: "ANNULEE" })).statusCode).toBe(409);
    await expect(prisma.$executeRawUnsafe(`UPDATE "PieceVente" SET "totalTTC" = 1 WHERE "id" = '${factureId}'`)).rejects.toThrow(/validée/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "LignePiece" WHERE "pieceId" = '${factureId}'`)).rejects.toThrow(/validée/);
    expect((await get("/api/facturation/controle")).json()).toEqual({ integre: true, pieces: 1 });
  });

  it("refuse de valider une facture vide", async () => {
    const f = (await post("/api/pieces", { type: "FACTURE", clientId })).json();
    expect((await post(`/api/pieces/${f.id}/valider`)).statusCode).toBe(400);
    expect((await post(`/api/pieces/${f.id}/statut`, { statut: "ANNULEE" })).json().statut).toBe("ANNULEE");
  });

  it("encaisse partiellement puis solde la facture", async () => {
    expect((await post("/api/reglements", { sens: "ENCAISSEMENT", mode: "VIREMENT", date: "2027-01-10", montant: 500, clientId, affectations: [{ pieceId: factureId, montant: 400 }] })).statusCode).toBe(400);
    expect((await post("/api/reglements", { sens: "ENCAISSEMENT", mode: "VIREMENT", date: "2027-01-10", montant: 900, clientId, affectations: [{ pieceId: factureId, montant: 900 }] })).statusCode).toBe(409);
    expect((await post("/api/reglements", { sens: "ENCAISSEMENT", mode: "VIREMENT", date: "2027-01-10", montant: 10, clientId: autreClient, affectations: [{ pieceId: factureId, montant: 10 }] })).statusCode).toBe(400);
    expect((await post("/api/reglements", { sens: "ENCAISSEMENT", mode: "VIREMENT", date: "2027-01-10", montant: 500, clientId, reference: "VIR SFP", affectations: [{ pieceId: factureId, montant: 500 }] })).statusCode).toBe(201);
    expect((await get(`/api/pieces/${factureId}`)).json()).toMatchObject({ solde: 189.83, etatPaiement: "PARTIELLE" });
    expect((await get("/api/pieces?type=FACTURE&impayees=oui")).json()).toHaveLength(1);
  });

  let avoirId = "";
  it("fait un avoir partiel, le valide, l'impute et rembourse le reste", async () => {
    const f = (await get(`/api/pieces/${factureId}`)).json();
    const ligneEcran = f.lignes[0];
    const a = await post(`/api/pieces/${factureId}/avoir`, { motif: "Écran retourné", lignes: [{ ligneId: ligneEcran.id, quantite: 1 }] });
    expect(a.statusCode).toBe(201);
    avoirId = a.json().id;
    expect(a.json()).toMatchObject({ type: "AVOIR", statut: "BROUILLON", totalHT: 238.68, totalTTC: 286.42 }); // 236,55 + 2,13
    const v = (await post(`/api/pieces/${avoirId}/valider`)).json();
    expect(v).toMatchObject({ numero: `AV-${annee}-00001`, statut: "VALIDEE", categorieOperation: "BIENS", dateEcheance: null });
    // un avoir total en plus dépasserait la facture
    const trop = (await post(`/api/pieces/${factureId}/avoir`)).json();
    expect((await post(`/api/pieces/${trop.id}/valider`)).statusCode).toBe(409);
    // imputation du solde de la facture, remboursement du reste
    expect((await post(`/api/pieces/${avoirId}/imputer`, { factureId, montant: 189.83 })).statusCode).toBe(201);
    expect((await get(`/api/pieces/${factureId}`)).json()).toMatchObject({ solde: 0, etatPaiement: "PAYEE" });
    expect((await get(`/api/pieces/${avoirId}`)).json().solde).toBe(96.59);
    expect((await post("/api/reglements", { sens: "REMBOURSEMENT", mode: "VIREMENT", date: "2027-01-20", montant: 96.59, clientId, affectations: [{ pieceId: avoirId, montant: 96.59 }] })).statusCode).toBe(201);
    expect((await get(`/api/pieces/${avoirId}`)).json()).toMatchObject({ solde: 0, etatPaiement: "PAYEE" });
    expect((await get("/api/facturation/controle")).json()).toEqual({ integre: true, pieces: 2 });
  });

  it("supprime un règlement saisi par erreur", async () => {
    const r = (await get(`/api/reglements?clientId=${clientId}`)).json().find((x: { sens: string }) => x.sens === "ENCAISSEMENT");
    expect((await app.inject({ method: "DELETE", url: `/api/reglements/${r.id}` })).statusCode).toBe(204);
    expect((await get(`/api/pieces/${factureId}`)).json().solde).toBe(500);
  });

  it("renseigne la société émettrice", async () => {
    expect((await app.inject({ method: "PUT", url: "/api/societe", payload: { siren: "123456789" } })).statusCode).toBe(400);
    const s = await app.inject({ method: "PUT", url: "/api/societe", payload: { raisonSociale: "LAFOURCADE IT", siren: "493318869", ville: "Pompaire" } });
    expect(s.json()).toMatchObject({ raisonSociale: "LAFOURCADE IT" });
  });

  it("garde un journal d'audit intègre", async () => {
    const lignes = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(verifierChaine(lignes.map((l) => ({ ...l, horodatage: l.horodatage.toISOString(), avant: l.avant ?? undefined, apres: l.apres ?? undefined })))).toBe(-1);
  });
});
