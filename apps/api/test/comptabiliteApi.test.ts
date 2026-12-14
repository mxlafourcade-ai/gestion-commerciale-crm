import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { sansAuthentification: true, ia: { proposer: async () => { throw new Error("non utilisé"); } } });
const post = (url: string, payload: unknown = {}) => app.inject({ method: "POST", url, payload: payload as object });
const put = (url: string, payload: unknown) => app.inject({ method: "PUT", url, payload: payload as object });
const get = (url: string) => app.inject({ method: "GET", url });
const aujourdhui = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());
const periode = `du=2026-01-01&au=${aujourdhui}`;
let clientId = "";
let factureId = "";
let reglementId = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "ElementExport","ExportComptable","Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  expect((await put("/api/comptabilite/parametres", {
    journalVentes: "VT", compteCollectifClients: "411000", compteEcoParticipation: "707000",
    comptesVente: { STOCKE: "707000", LICENCE: "707000", SERVICE: "706000", FORFAIT: "706000", GARANTIE: "706000", ABONNEMENT: "706000", LIBRE: "707000" },
    comptesTva: { "20": "445712", "10": "445711", "5.5": "445710", "2.1": "445713" },
    tresorerie: { VIREMENT: { journal: "BQ", libelleJournal: "Banque", compte: "512000" }, CHEQUE: { journal: "BQ", libelleJournal: "Banque", compte: "511200" }, CARTE: { journal: "BQ", libelleJournal: "Banque", compte: "512000" }, PRELEVEMENT: { journal: "BQ", libelleJournal: "Banque", compte: "512000" }, ESPECES: { journal: "CA", libelleJournal: "Caisse", compte: "530000" } },
  })).statusCode).toBe(200);
  await put("/api/societe", { raisonSociale: "LAFOURCADE IT", siren: "931866081" });
  clientId = (await post("/api/clients", { code: "CL00003", raisonSociale: "SOCIETE FORMAGE PLASTIQUE", siren: "627220254", compteComptable: "SFP" })).json().id;
  const ecran = (await post("/api/articles", { code: "ECR-0001", designation: "Écran Dell", prixVenteHT: 249 })).json().id;
  const install = (await post("/api/articles", { code: "PRE-0001", designation: "Installation", type: "SERVICE", prixVenteHT: 65 })).json().id;
  const f = (await post("/api/pieces", { type: "FACTURE", clientId, lignes: [{ articleId: ecran, designation: "Écran", quantite: 2, prixUnitaireHT: 249, ecoParticipationHT: 2.13 }, { articleId: install, designation: "Installation", quantite: 1, prixUnitaireHT: 65 }] })).json();
  factureId = f.id;
  expect((await post(`/api/pieces/${factureId}/valider`)).statusCode).toBe(200);
  reglementId = (await post("/api/reglements", { sens: "ENCAISSEMENT", mode: "VIREMENT", date: new Date().toISOString(), montant: 100, clientId, reference: "VIR SFP", affectations: [{ pieceId: factureId, montant: 100 }] })).json().id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("API export comptable", () => {
  it("refuse un paramétrage invalide", async () => {
    expect((await put("/api/comptabilite/parametres", { compteCollectifClients: "41 1000" })).statusCode).toBe(400);
    expect((await get("/api/comptabilite/parametres")).json().compteCollectifClients).toBe("411000");
  });

  it("montre l'aperçu des écritures, équilibré", async () => {
    const a = (await get(`/api/comptabilite/apercu?${periode}`)).json();
    expect(a).toMatchObject({ nbPieces: 1, nbReglements: 1, anomalies: [] });
    const d = a.ecritures.reduce((s: number, e: { debit: number }) => s + e.debit * 100, 0);
    const c = a.ecritures.reduce((s: number, e: { credit: number }) => s + e.credit * 100, 0);
    expect(Math.round(d)).toBe(Math.round(c));
    expect(a.ecritures[0]).toMatchObject({ compte: "411000", compteTiers: "SFP", debit: 680.71 });
    expect(a.ecritures.find((e: { compte: string }) => e.compte === "706000").credit).toBe(65);
  });

  it("exporte une fois, puis plus rien à exporter", async () => {
    const r = await post("/api/comptabilite/exports", { du: "2026-01-01", au: aujourdhui });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ nbEcritures: 6, totalDebit: 780.71 });
    expect(r.json().numero).toMatch(/^EXP-\d{4}-00001$/);
    const encore = await post("/api/comptabilite/exports", { du: "2026-01-01", au: aujourdhui });
    expect(encore.statusCode).toBe(409);
    expect((await get(`/api/comptabilite/apercu?${periode}`)).json().ecritures).toHaveLength(0);
    const lots = (await get("/api/comptabilite/exports")).json();
    expect(lots).toHaveLength(1);

    const fec = await get(`/api/comptabilite/exports/${lots[0].id}/fichier?format=fec`);
    expect(fec.headers["content-disposition"]).toContain(`931866081FEC${aujourdhui.replaceAll("-", "")}.txt`);
    const lignes = fec.body.split("\r\n").filter(Boolean);
    expect(lignes).toHaveLength(7);
    expect(lignes[0].startsWith("JournalCode\tJournalLib")).toBe(true);
    const sage = await get(`/api/comptabilite/exports/${lots[0].id}/fichier?format=sage`);
    expect(sage.body).toContain(";512000;;Règlement".normalize().slice(0, 9));
  });

  it("bloque la suppression d'un règlement transmis et l'altération d'un lot", async () => {
    const r = await app.inject({ method: "DELETE", url: `/api/reglements/${reglementId}` });
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toMatch(/EXP-/);
    await expect(prisma.exportComptable.deleteMany({})).rejects.toThrow();
  });

  it("refuse une période à l'envers", async () => {
    expect((await post("/api/comptabilite/exports", { du: "2026-12-31", au: "2026-01-01" })).statusCode).toBe(400);
  });
});
