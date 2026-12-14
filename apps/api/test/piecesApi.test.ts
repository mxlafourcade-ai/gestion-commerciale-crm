import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { sansAuthentification: true, ia: { proposer: async () => { throw new Error("non utilisé"); } } });
let clientId = "";
let articleId = "";
const annee = new Date().getFullYear();

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  clientId = (await app.inject({ method: "POST", url: "/api/clients", payload: { code: "CL00003", raisonSociale: "SOCIETE FORMAGE PLASTIQUE", siren: "627220254", ville: "Châtillon-sur-Thouet", conditionsPaiement: "30 jours fin de mois" } })).json().id;
  articleId = (await app.inject({ method: "POST", url: "/api/articles", payload: { code: "ECR-0001", designation: "Écran Dell Pro 27 P2726HE", prixAchatHT: 190.4, prixVenteHT: 249, ecoParticipationHT: 2.13, suiviSerie: true } })).json().id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const ligneEcran = () => ({ articleId, designation: "Écran Dell Pro 27 P2726HE", quantite: 2, prixUnitaireHT: 249, remisePct: 5, tauxTva: 20, ecoParticipationHT: 2.13 });

describe("API devis et commandes", () => {
  let devisId = "";
  it("crée un devis numéroté avec totaux, marge et coordonnées client figées", async () => {
    const r = await app.inject({
      method: "POST",
      url: "/api/pieces",
      payload: { type: "DEVIS", clientId, objet: "Renouvellement écrans", lignes: [ligneEcran(), { type: "TEXTE", designation: "Livraison incluse" }, { designation: "Installation", quantite: 1.5, prixUnitaireHT: 65, unite: "H" }] },
    });
    expect(r.statusCode).toBe(201);
    const d = r.json();
    devisId = d.id;
    expect(d).toMatchObject({ numero: `DEV-${annee}-00001`, statut: "BROUILLON", clientNom: "SOCIETE FORMAGE PLASTIQUE", clientSiren: "627220254", conditionsPaiement: "30 jours fin de mois" });
    expect(d.totalHT).toBe(574.86); // 473,10 + 4,26 + 97,50
    expect(d.totalTVA).toBe(114.97);
    expect(d.totalTTC).toBe(689.83);
    expect(d.lignes[0]).toMatchObject({ ordre: 1, code: "ECR-0001", prixAchatHT: 190.4, montantHT: 477.36 });
    expect(d.marge).toMatchObject({ montant: 92.3, lignesSansPrixAchat: 1 }); // 473,10 − 2 × 190,40
    expect(new Date(d.dateValidite).getTime() - new Date(d.date).getTime()).toBe(30 * 86400_000);
    const second = await app.inject({ method: "POST", url: "/api/pieces", payload: { type: "DEVIS", clientId } });
    expect(second.json().numero).toBe(`DEV-${annee}-00002`);
  });

  it("modifie l'en-tête sans toucher aux lignes, puis remplace les lignes", async () => {
    const r1 = await app.inject({ method: "PUT", url: `/api/pieces/${devisId}`, payload: { referenceClient: "BC-778" } });
    expect(r1.json()).toMatchObject({ referenceClient: "BC-778", objet: "Renouvellement écrans", totalHT: 574.86 });
    expect(r1.json().lignes).toHaveLength(3);
    const r2 = await app.inject({ method: "PUT", url: `/api/pieces/${devisId}`, payload: { lignes: [ligneEcran()] } });
    expect(r2.json()).toMatchObject({ totalHT: 477.36, totalTTC: 572.83 });
  });

  it("refuse une transition de statut impossible", async () => {
    const r = await app.inject({ method: "POST", url: `/api/pieces/${devisId}/statut`, payload: { statut: "LIVREE" } });
    expect(r.statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: `/api/pieces/${devisId}/statut`, payload: { statut: "ENVOYE" } })).json().statut).toBe("ENVOYE");
  });

  it("transforme le devis en commande et bloque ensuite le devis", async () => {
    const r = await app.inject({ method: "POST", url: `/api/pieces/${devisId}/transformer`, payload: {} });
    expect(r.statusCode).toBe(201);
    const c = r.json();
    expect(c).toMatchObject({ type: "COMMANDE", numero: `CMD-${annee}-00001`, statut: "EN_COURS", referenceClient: "BC-778", totalHT: 477.36, origine: { id: devisId } });
    const devis = (await app.inject({ method: "GET", url: `/api/pieces/${devisId}` })).json();
    expect(devis.statut).toBe("ACCEPTE");
    expect(devis.suites[0].numero).toBe(c.numero);
    expect((await app.inject({ method: "PUT", url: `/api/pieces/${devisId}`, payload: { objet: "x" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: `/api/pieces/${devisId}/transformer`, payload: {} })).statusCode).toBe(409);
  });

  it("liste et recherche les pièces", async () => {
    const devis = (await app.inject({ method: "GET", url: "/api/pieces?type=DEVIS" })).json();
    expect(devis.map((p: { numero: string }) => p.numero)).toEqual([`DEV-${annee}-00002`, `DEV-${annee}-00001`]);
    expect((await app.inject({ method: "GET", url: "/api/pieces?q=BC-778" })).json()).toHaveLength(2);
  });

  it("refuse un fournisseur comme client et un article inconnu", async () => {
    const f = (await app.inject({ method: "POST", url: "/api/clients", payload: { code: "F1", type: "FOURNISSEUR", raisonSociale: "DELL" } })).json();
    expect((await app.inject({ method: "POST", url: "/api/pieces", payload: { type: "DEVIS", clientId: f.id } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/pieces", payload: { type: "DEVIS", clientId, lignes: [{ ...ligneEcran(), articleId: "00000000-0000-4000-8000-000000000000" }] } })).statusCode).toBe(400);
  });

  it("garde un journal d'audit intègre", async () => {
    const lignes = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(verifierChaine(lignes.map((l) => ({ ...l, horodatage: l.horodatage.toISOString(), avant: l.avant ?? undefined, apres: l.apres ?? undefined })))).toBe(-1);
  });
});
