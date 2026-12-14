import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";
import { IANonConfiguree, type FournisseurIA, type PropositionArticle } from "../src/ia/propositionArticle.js";

const prisma = new PrismaClient();
const propositionDell: PropositionArticle = {
  designation: "Écran Dell Pro 27 Plus hub USB-C P2726HE",
  description: "27 pouces QHD IPS\nHub USB-C 90 W, RJ45",
  marque: "Dell",
  referenceFabricant: "P2726HE",
  codeBarres: "123", // invalide : doit être retiré
  familleCode: "ECR",
  type: "STOCKE",
  unite: "U",
  suiviSerie: true,
  garantieMois: 36,
  dureeMois: null,
  prixAchatHT: 190.4,
  ecoParticipationHT: 2.13,
  confiance: "haute",
  aVerifier: [],
};
const textesRecus: string[] = [];
const iaFactice: FournisseurIA = {
  async proposer(d) {
    textesRecus.push(d.texte);
    if (d.texte === "sans-cle") throw new IANonConfiguree();
    return propositionDell;
  },
};
const app = construireApp(prisma, { sansAuthentification: true, ia: iaFactice });

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("API catalogue", () => {
  it("propose une fiche par l'IA sans rien enregistrer", async () => {
    const r = await app.inject({ method: "POST", url: "/api/articles/proposition", payload: { texte: "Dell P2726HE 2 x 190,40 €" } });
    expect(r.statusCode).toBe(200);
    const corps = r.json();
    expect(corps.fiche).toMatchObject({ designation: propositionDell.designation, codeBarres: null, prixVenteHT: null, origine: "IA", suiviSerie: true });
    expect(corps.fiche.familleId).toBeTruthy();
    expect(corps.aVerifier.join(" ")).toMatch(/Code-barres proposé invalide/);
    expect(corps.aVerifier.join(" ")).toMatch(/Prix de vente à fixer/);
    expect(corps.doublons).toEqual([]);
    expect(await prisma.article.count()).toBe(0);
    expect(textesRecus).toEqual(["Dell P2726HE 2 x 190,40 €"]);
  });

  it("explique quand l'IA n'est pas configurée", async () => {
    const r = await app.inject({ method: "POST", url: "/api/articles/proposition", payload: { texte: "sans-cle" } });
    expect(r.statusCode).toBe(503);
    expect(r.json().message).toMatch(/ANTHROPIC_API_KEY/);
  });

  let id = "";
  it("crée l'article validé, avec code par famille et prix calculés", async () => {
    const { fiche } = (await app.inject({ method: "POST", url: "/api/articles/proposition", payload: { texte: "P2726HE" } })).json();
    const r = await app.inject({ method: "POST", url: "/api/articles", payload: { ...fiche, prixVenteHT: 249 } });
    expect(r.statusCode).toBe(201);
    const a = r.json();
    id = a.id;
    expect(a).toMatchObject({ code: "ECR-0001", referenceNormalisee: "P2726HE", prixAchatHT: 190.4, prixVenteHT: 249, tauxTva: 20, origine: "IA" });
    expect(a.calcul).toMatchObject({ prixVenteTTC: 301.36, marge: 58.6 });
    const second = await app.inject({ method: "POST", url: "/api/articles", payload: { designation: "Écran Dell Pro 27 P2726H", familleId: fiche.familleId, referenceFabricant: "P2726H" } });
    expect(second.json().code).toBe("ECR-0002");
  });

  it("signale le doublon à la proposition suivante et refuse la même référence", async () => {
    const p = (await app.inject({ method: "POST", url: "/api/articles/proposition", payload: { texte: "P2726HE" } })).json();
    expect(p.doublons[0]).toMatchObject({ code: "ECR-0001", motif: "reference" });
    const r = await app.inject({ method: "POST", url: "/api/articles", payload: { designation: "Autre", referenceFabricant: "p2726 he" } });
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toMatch(/référence fabricant/);
  });

  it("refuse un code-barres ou un taux de TVA invalides", async () => {
    expect((await app.inject({ method: "POST", url: "/api/articles", payload: { designation: "X", codeBarres: "4006381333932" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/articles", payload: { designation: "X", tauxTva: 19.6 } })).statusCode).toBe(400);
  });

  it("modifie partiellement sans écraser les autres champs", async () => {
    const r = await app.inject({ method: "PUT", url: `/api/articles/${id}`, payload: { prixVenteHT: 259 } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ prixVenteHT: 259, suiviSerie: true, tauxTva: 20, ecoParticipationHT: 2.13, type: "STOCKE", origine: "IA" });
  });

  it("rattache un fournisseur et retrouve l'article par sa référence", async () => {
    const dell = await app.inject({ method: "POST", url: "/api/clients", payload: { code: "FRN-DELL", type: "FOURNISSEUR", raisonSociale: "DELL SAS" } });
    const r = await app.inject({ method: "POST", url: `/api/articles/${id}/fournisseurs`, payload: { fournisseurId: dell.json().id, referenceFournisseur: "210-BRXX", prixAchatHT: 190.4, principal: true } });
    expect(r.statusCode).toBe(201);
    const deuxFois = await app.inject({ method: "POST", url: `/api/articles/${id}/fournisseurs`, payload: { fournisseurId: dell.json().id } });
    expect(deuxFois.statusCode).toBe(409);
    expect(deuxFois.json().message).toMatch(/fournisseur est déjà lié/);
    const fiche = (await app.inject({ method: "GET", url: `/api/articles/${id}` })).json();
    expect(fiche.fournisseurs[0]).toMatchObject({ referenceFournisseur: "210-BRXX", prixAchatHT: 190.4, fournisseur: { raisonSociale: "DELL SAS" } });
    const liste = (await app.inject({ method: "GET", url: "/api/articles?q=p2726-he" })).json();
    expect(liste.map((a: { code: string }) => a.code)).toEqual(["ECR-0001"]);
  });

  it("journalise chaque écriture dans une chaîne intègre", async () => {
    const lignes = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(lignes.filter((l) => l.objet === "Article").length).toBe(3);
    expect(verifierChaine(lignes.map((l) => ({ ...l, horodatage: l.horodatage.toISOString(), avant: l.avant ?? undefined, apres: l.apres ?? undefined })))).toBe(-1);
  });
});
