// Réception assistée : lecture du bon de livraison par une fausse IA, rapprochement, isolement par société.
// L'analyse ne doit rien écrire en stock et ne conserve pas le document.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";
import { lecteurBLParDefaut, type DocumentBL, type LectureBL } from "../src/ia/lectureBL.js";

const prisma = new PrismaClient();
const lus: { type: string; octets: number }[] = [];
let lecture: LectureBL;
const app = construireApp(prisma, {
  sansAuthentification: true,
  ia: { proposer: async () => { throw new Error("non utilisé"); } },
  lecteurBL: { modele: "faux", lire: async (d: DocumentBL) => { lus.push({ type: d.type, octets: d.octets.length }); return lecture; } },
});
const post = (url: string, payload: unknown = {}) => app.inject({ method: "POST", url, payload: payload as object });

function multipart(contenu: Buffer, nom = "bl.jpg", type = "image/jpeg") {
  const b = "----limite";
  const debut = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="fichier"; filename="${nom}"\r\nContent-Type: ${type}\r\n\r\n`);
  return { payload: Buffer.concat([debut, contenu, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { "content-type": `multipart/form-data; boundary=${b}` } };
}
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(2000, 32)]);
const analyser = (contenu: Buffer, nom?: string, type?: string, a = app) => a.inject({ method: "POST", url: "/api/stock/reception/analyse-bl", ...multipart(contenu, nom, type) });

let depotId = "";
let dell = "";
let ecran = "";
let cable = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Famille","Depot","Contact","Tiers","Session","Utilisateur","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  depotId = (await app.inject({ method: "GET", url: "/api/depots" })).json()[0].id;
  dell = (await post("/api/clients", { code: "F00001", type: "FOURNISSEUR", raisonSociale: "DELL SAS", siren: "351528229" })).json().id;
  await post("/api/clients", { code: "F00002", type: "FOURNISSEUR", raisonSociale: "LDLC.com" });
  ecran = (await post("/api/articles", { code: "ECR-0001", designation: "Écran Dell P2726HE", referenceFabricant: "P2726HE", suiviSerie: true, prixAchatHT: 190.4 })).json().id;
  cable = (await post("/api/articles", { code: "ACC-0001", designation: "Câble USB-C 1 m", prixAchatHT: 4 })).json().id;
  expect((await post(`/api/articles/${cable}/fournisseurs`, { fournisseurId: dell, referenceFournisseur: "470-AEGH" })).statusCode).toBe(201);
  expect((await post("/api/stock/receptions", { depotId, lignes: [{ articleId: ecran, quantite: 1, numerosSerie: ["SN-ANCIEN"] }] })).statusCode).toBe(201);
  // Autre société, avec son propre catalogue : son article ne doit jamais être proposé.
  const autre = await prisma.societe.create({ data: { code: "AUTRE", raisonSociale: "Autre société", createdAt: new Date(Date.now() + 60_000) } });
  await prisma.article.create({ data: { societeId: autre.id, code: "PC-0001", designation: "Portable Dell XPS 13", referenceFabricant: "XPS9350", referenceNormalisee: "XPS9350" } });
  await prisma.tiers.create({ data: { societeId: autre.id, code: "F9", type: "FOURNISSEUR", raisonSociale: "Ingram Micro", siren: "433241478" } });

  lecture = {
    fournisseur: { nom: "Dell S.A.S.", siren: null, tva: "FR20 351528229" },
    numeroBL: "7400017150697",
    date: "2026-12-15",
    numeroCommandeClient: "CMD-2026-0042",
    lignes: [
      { referenceFabricant: "P2726-HE", referenceFournisseur: "210-BRQX", designation: "Dell Pro 27 Plus Hub Monitor", quantite: 3, numerosSerie: ["sn-a1", "SN-A2", "SN-ANCIEN"], ean: null, illisible: [] },
      { referenceFabricant: null, referenceFournisseur: "470-AEGH", designation: "Câble USB-C", quantite: 10, numerosSerie: [], ean: null, illisible: [] },
      { referenceFabricant: "XPS9350", referenceFournisseur: null, designation: "Portable Dell XPS 13", quantite: 1, numerosSerie: ["XPS-1"], ean: null, illisible: ["prix"] },
    ],
    champsIllisibles: ["adresse de livraison"],
    remarque: null,
  };
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("analyse d'un bon de livraison", () => {
  it("pré-remplit fournisseur, BL et lignes rapprochées, sans rien écrire en stock", async () => {
    const mouvementsAvant = await prisma.mouvementStock.count();
    const seriesAvant = await prisma.numeroSerie.count();
    const r = await analyser(JPEG, "photo.png", "image/png"); // nom et type annoncés trompeurs : la signature fait foi
    expect(r.statusCode).toBe(200);
    expect(lus.at(-1)).toEqual({ type: "image/jpeg", octets: JPEG.length });
    const a = r.json();
    expect(a.fournisseur.propose).toMatchObject({ id: dell, motif: "siren", confiance: "haute" });
    expect(a).toMatchObject({ numeroBL: "7400017150697", date: "2026-12-15", commentaire: "BL du 15/12/2026 — commande CMD-2026-0042" });
    expect(a.alertes).toEqual(["Illisible : adresse de livraison."]);
    const [l1, l2, l3] = a.lignes;
    expect(l1).toMatchObject({ articleId: ecran, confiance: "haute", motif: "referenceFabricant", quantite: 3, series: ["SN-A1", "SN-A2", "SN-ANCIEN"] });
    expect(l1.alertes.join(" ")).toMatch(/Déjà en stock : SN-ANCIEN/);
    expect(l2).toMatchObject({ articleId: cable, confiance: "haute", motif: "referenceFournisseur", quantite: 10, series: [] });
    expect(await prisma.mouvementStock.count()).toBe(mouvementsAvant);
    expect(await prisma.numeroSerie.count()).toBe(seriesAvant);
    // Isolement : l'article de l'autre société n'est ni choisi ni proposé.
    expect(l3).toMatchObject({ articleId: null, texteAssistant: "XPS9350  Portable Dell XPS 13" });
    expect(l3.candidats).toEqual([]);
    expect(l3.alertes).toContain("Illisible : prix.");
  });

  it("accepte un PDF ; journalise l'analyse sans le contenu du document", async () => {
    expect((await analyser(PDF, "bl.pdf", "application/pdf")).statusCode).toBe(200);
    expect(lus.at(-1)?.type).toBe("application/pdf");
    // Jusqu'à 15 Mo pour un PDF ; au-delà, refus clair.
    expect((await analyser(Buffer.concat([PDF, Buffer.alloc(12 * 1024 * 1024)]), "gros.pdf", "application/pdf")).statusCode).toBe(200);
    const trop = await analyser(Buffer.concat([PDF, Buffer.alloc(16 * 1024 * 1024)]), "trop.pdf", "application/pdf");
    expect(trop.statusCode).toBe(413);
    expect(trop.json().message).toMatch(/15 Mo/);
    const j = await prisma.journalAudit.findMany({ where: { action: "analyse_bl" } });
    expect(j).toHaveLength(3);
    expect(j[0]).toMatchObject({ objet: "Reception", apres: { type: "image/jpeg", modele: "faux", lignes: 3, rapprochees: 2, fournisseurId: dell } });
    expect(JSON.stringify(j.map((x) => x.apres))).not.toMatch(/SN-A1|7400017150697|P2726/);
    const lignes = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(verifierChaine(lignes.map((l) => ({ ...l, horodatage: l.horodatage.toISOString(), avant: l.avant ?? undefined, apres: l.apres ?? undefined })))).toBe(-1);
  });

  it("ne rapproche pas un fournisseur d'une autre société", async () => {
    const avant = lecture;
    lecture = { ...avant, fournisseur: { nom: "Ingram Micro", siren: "433241478", tva: null }, numeroBL: null };
    const a = (await analyser(JPEG)).json();
    lecture = avant;
    expect(a.fournisseur).toMatchObject({ propose: null, candidats: [] });
    expect(a.alertes.join(" ")).toMatch(/« Ingram Micro » introuvable.*N° de bon de livraison non lu/);
  });

  it("refuse les fichiers qui ne sont ni une photo ni un PDF, et le HEIC avec un message clair", async () => {
    const n = lus.length;
    const exe = await analyser(Buffer.concat([Buffer.from("MZ"), Buffer.alloc(2000)]), "bl.pdf", "application/pdf");
    expect(exe.statusCode).toBe(415);
    expect(exe.json().message).toMatch(/Type de fichier refusé/);
    const heic = await analyser(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(2000)]), "IMG_0001.HEIC", "image/heic");
    expect(heic.statusCode).toBe(415);
    expect(heic.json().message).toMatch(/HEIC/);
    expect((await post("/api/stock/reception/analyse-bl", { fichier: "x" })).statusCode).toBe(400);
    expect(lus.length).toBe(n); // rien n'a été envoyé à l'IA
  });

  it("IA non configurée : erreur 503 explicite", async () => {
    const cle = process.env.ANTHROPIC_API_KEY;
    const jeton = process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    const sansIA = construireApp(prisma, { sansAuthentification: true, lecteurBL: lecteurBLParDefaut(), ia: { proposer: async () => { throw new Error("non utilisé"); } } });
    if (cle) process.env.ANTHROPIC_API_KEY = cle;
    if (jeton) process.env.ANTHROPIC_AUTH_TOKEN = jeton;
    await sansIA.ready();
    const r = await analyser(JPEG, undefined, undefined, sansIA);
    await sansIA.close();
    expect(r.statusCode).toBe(503);
    expect(r.json().message).toMatch(/ANTHROPIC_API_KEY dans apps\/api\/\.env/);
  });
});
