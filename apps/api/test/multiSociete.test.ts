// Multi-société : B emprunte le catalogue de A mais a ses propres clients et son propre stock.
// Vérifie l'isolement (404 hors de la société), le partage du catalogue, la numérotation séparée et les accès.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { ia: { proposer: async () => { throw new Error("non utilisé"); } } });
const annee = new Date().getFullYear();

/** Petit navigateur : garde le cookie de session entre les requêtes. */
function navigateur() {
  let cookie = "";
  const req = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) => {
    const r = await app.inject({ method, url, payload: payload as object, headers: cookie ? { cookie } : {} });
    const pose = r.cookies.find((c) => c.name === "session");
    if (pose) cookie = pose.value ? `session=${pose.value}` : "";
    return r;
  };
  return { req };
}

const admin = navigateur();
let A = "";
let B = "";
let clientA = "";
let articleA = "";
let depotA = "";
let devisA = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Session","Utilisateur","Societe","JournalAudit","Tiers","Article","Famille","Depot","Compteur","PieceVente","MouvementStock","NumeroSerie" RESTART IDENTITY CASCADE`);
  await app.ready();
  // Premier lancement : la première société est créée, l'administrateur y a accès.
  expect((await admin.req("POST", "/api/auth/initialisation", { identifiant: "thibaud", nom: "Thibaud", motDePasse: "Lafourcade-2027!" })).statusCode).toBe(201);
  A = (await admin.req("GET", "/api/societe")).json().id;
  const renomme = await admin.req("PUT", `/api/admin/societes/${A}`, { code: "it", raisonSociale: "LAFOURCADE IT" });
  expect(renomme.json()).toMatchObject({ code: "IT", raisonSociale: "LAFOURCADE IT", catalogueDeId: null });
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("création des sociétés et partage", () => {
  it("crée B qui emprunte le catalogue de A ; le créateur y a accès", async () => {
    const r = await admin.req("POST", "/api/admin/societes", { code: "GL", raisonSociale: "GROUPE LAFOURCADE", siren: "493318869", catalogueDeId: A, clientsDeId: null, stockDeId: null });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ code: "GL", catalogueDeId: A, clientsDeId: null, stockDeId: null, catalogueDe: { code: "IT" } });
    B = r.json().id;
    // Stock propre : un dépôt PRINCIPAL ; catalogue emprunté : pas de familles à elle ; paramètres comptables à elle.
    expect(await prisma.depot.count({ where: { societeId: B } })).toBe(1);
    expect(await prisma.famille.count({ where: { societeId: B } })).toBe(0);
    expect(await prisma.parametresComptables.count({ where: { societeId: B } })).toBe(1);
    const societes = (await admin.req("GET", "/api/societes")).json();
    expect(societes.map((s: { code: string; active: boolean }) => [s.code, s.active])).toEqual([["IT", true], ["GL", false]]);
  });

  it("refuse les chaînes : une société qui emprunte ne peut pas servir de source", async () => {
    const r = await admin.req("POST", "/api/admin/societes", { code: "X", raisonSociale: "Chaîne", catalogueDeId: B });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(/emprunte déjà/);
    expect((await admin.req("POST", "/api/admin/societes", { code: "gl", raisonSociale: "Doublon" })).statusCode).toBe(409);
  });

  it("le partage ne se modifie plus après la création", async () => {
    expect((await admin.req("PUT", `/api/admin/societes/${B}`, { catalogueDeId: null })).statusCode).toBe(409);
    expect((await admin.req("PUT", `/api/admin/societes/${A}`, { stockDeId: B })).statusCode).toBe(409);
    const s = await admin.req("PUT", `/api/admin/societes/${B}`, { ville: "Parthenay" });
    expect(s.json()).toMatchObject({ ville: "Parthenay", catalogueDeId: A });
  });
});

describe("travail dans A, puis isolement depuis B", () => {
  it("prépare des données dans A", async () => {
    clientA = (await admin.req("POST", "/api/clients", { code: "CLA", raisonSociale: "CLIENT DE A" })).json().id;
    const familles = (await admin.req("GET", "/api/familles")).json() as { id: string; code: string }[];
    articleA = (await admin.req("POST", "/api/articles", { designation: "Écran Dell", familleId: familles.find((f) => f.code === "ECR")!.id, prixVenteHT: 200 })).json().id;
    depotA = (await admin.req("GET", "/api/depots")).json()[0].id;
    expect((await admin.req("POST", "/api/stock/receptions", { depotId: depotA, lignes: [{ articleId: articleA, quantite: 5, prixUnitaireHT: 120 }] })).statusCode).toBe(201);
    const d1 = await admin.req("POST", "/api/pieces", { type: "DEVIS", clientId: clientA, lignes: [{ articleId: articleA, designation: "Écran", quantite: 1, prixUnitaireHT: 200 }] });
    expect(d1.json().numero).toBe(`DEV-${annee}-00001`);
    devisA = (await admin.req("POST", "/api/pieces", { type: "DEVIS", clientId: clientA, lignes: [] })).json().id;
    const f = (await admin.req("POST", "/api/pieces", { type: "FACTURE", clientId: clientA, lignes: [{ designation: "Prestation", quantite: 1, prixUnitaireHT: 100 }] })).json().id;
    expect((await admin.req("POST", `/api/pieces/${f}/valider`)).json().numero).toBe(`FAC-${annee}-00001`);
  });

  it("change de société active (journalisé) et lit la société active", async () => {
    const r = await admin.req("POST", "/api/session/societe", { societeId: B });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: B, code: "GL", active: true });
    expect((await admin.req("GET", "/api/societe")).json()).toMatchObject({ id: B, raisonSociale: "GROUPE LAFOURCADE" });
    const etat = (await admin.req("GET", "/api/auth/etat")).json();
    expect(etat.societe).toMatchObject({ id: B, code: "GL" });
    expect(etat.societes).toHaveLength(2);
    const j = await prisma.journalAudit.findFirst({ where: { action: "changement_societe" } });
    expect(j).toMatchObject({ societeId: A, apres: { societeId: B } });
  });

  it("un client de A est invisible depuis B (404) et inutilisable", async () => {
    expect((await admin.req("GET", `/api/clients/${clientA}`)).statusCode).toBe(404);
    expect((await admin.req("PUT", `/api/clients/${clientA}`, { ville: "Fuite" })).statusCode).toBe(404);
    expect((await admin.req("GET", "/api/clients")).json()).toHaveLength(0);
    expect((await admin.req("GET", `/api/crm/clients/${clientA}`)).statusCode).toBe(404);
    // Écriture croisée : devis de B avec un client de A
    const croise = await admin.req("POST", "/api/pieces", { type: "DEVIS", clientId: clientA, lignes: [] });
    expect(croise.statusCode).toBe(400);
    expect((await admin.req("POST", "/api/opportunites", { tiersId: clientA, titre: "Fuite" })).statusCode).toBe(400);
  });

  it("les pièces de A sont invisibles depuis B", async () => {
    expect((await admin.req("GET", `/api/pieces/${devisA}`)).statusCode).toBe(404);
    expect((await admin.req("PUT", `/api/pieces/${devisA}`, { objet: "Fuite" })).statusCode).toBe(404);
    expect((await admin.req("GET", "/api/pieces")).json()).toHaveLength(0);
    expect((await admin.req("GET", "/api/facturation/controle")).json()).toMatchObject({ integre: true, pieces: 0 });
  });

  it("un article de A est visible depuis B (catalogue partagé)", async () => {
    expect((await admin.req("GET", `/api/articles/${articleA}`)).json()).toMatchObject({ id: articleA, designation: "Écran Dell" });
    expect((await admin.req("GET", "/api/articles")).json().map((a: { id: string }) => a.id)).toEqual([articleA]);
    expect((await admin.req("GET", "/api/familles")).json().length).toBeGreaterThan(0);
  });

  it("les dépôts et le stock de A ne sont pas visibles depuis B", async () => {
    const depots = (await admin.req("GET", "/api/depots")).json() as { id: string; code: string }[];
    expect(depots.map((d) => d.code)).toEqual(["PRINCIPAL"]);
    expect(depots[0]!.id).not.toBe(depotA);
    const stock = (await admin.req("GET", "/api/stock")).json();
    expect(stock).toHaveLength(1);
    expect(stock[0]).toMatchObject({ id: articleA, enStock: 0, parDepot: { PRINCIPAL: 0 } });
    const fiche = (await admin.req("GET", `/api/stock/articles/${articleA}`)).json();
    expect(fiche.parDepot).toHaveLength(1);
    expect(fiche.mouvements).toHaveLength(0);
    expect((await admin.req("GET", "/api/stock/mouvements")).json()).toHaveLength(0);
    // Écriture croisée : réception de B dans un dépôt de A
    const r = await admin.req("POST", "/api/stock/receptions", { depotId: depotA, lignes: [{ articleId: articleA, quantite: 1 }] });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(/Dépôt introuvable/);
    // Un dépôt de même code est permis dans une autre société
    expect((await admin.req("POST", "/api/depots", { code: "NIORT", libelle: "Niort" })).statusCode).toBe(201);
  });

  it("la numérotation des devis et factures repart à 00001 dans B", async () => {
    const clientB = (await admin.req("POST", "/api/clients", { code: "CLA", raisonSociale: "CLIENT DE B" })).json().id; // même code permis : autre référentiel
    expect(clientB).toBeTruthy();
    const d = await admin.req("POST", "/api/pieces", { type: "DEVIS", clientId: clientB, lignes: [{ articleId: articleA, designation: "Écran", quantite: 1, prixUnitaireHT: 210 }] });
    expect(d.statusCode).toBe(201);
    expect(d.json().numero).toBe(`DEV-${annee}-00001`);
    const f = (await admin.req("POST", "/api/pieces", { type: "FACTURE", clientId: clientB, lignes: [{ designation: "Prestation", quantite: 1, prixUnitaireHT: 50 }] })).json().id;
    const v = (await admin.req("POST", `/api/pieces/${f}/valider`)).json();
    expect(v.numero).toBe(`FAC-${annee}-00001`);
    expect(v.empreintePrecedente).toBeNull(); // chaîne des factures propre à B
    // Impression : l'émetteur est la société active
    expect((await admin.req("GET", `/api/pieces/${f}`)).json().emetteur).toMatchObject({ id: B, siren: "493318869" });
    expect((await admin.req("GET", "/api/facturation/controle")).json()).toMatchObject({ integre: true, pieces: 1 });
  });

  it("retour dans A : ses données sont intactes et la numérotation continue", async () => {
    expect((await admin.req("POST", "/api/session/societe", { societeId: A })).statusCode).toBe(200);
    expect((await admin.req("GET", `/api/clients/${clientA}`)).statusCode).toBe(200);
    expect((await admin.req("GET", "/api/clients")).json()).toHaveLength(1);
    const d = await admin.req("POST", "/api/pieces", { type: "DEVIS", clientId: clientA, lignes: [] });
    expect(d.json().numero).toBe(`DEV-${annee}-00003`);
    expect((await admin.req("GET", "/api/stock")).json()[0]).toMatchObject({ enStock: 5 });
    // Le journal d'audit reste une seule chaîne intacte, chaque entrée portant sa société.
    const journal = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(verifierChaine(journal.map((j) => ({ ...j, horodatage: j.horodatage.toISOString(), avant: j.avant ?? undefined, apres: j.apres ?? undefined })))).toBe(-1);
    expect(new Set(journal.map((j) => j.societeId).filter(Boolean))).toEqual(new Set([A, B]));
  });
});

describe("accès des utilisateurs aux sociétés", () => {
  it("un utilisateur sans accès à B reçoit 403 en changeant de société", async () => {
    expect((await admin.req("POST", "/api/utilisateurs", { identifiant: "paul", nom: "Paul", role: "COMMERCIAL", motDePasse: "Provisoire-1234", societeIds: [] })).statusCode).toBe(400);
    const cree = await admin.req("POST", "/api/utilisateurs", { identifiant: "paul", nom: "Paul", role: "COMMERCIAL", motDePasse: "Provisoire-1234", societeIds: [A] });
    expect(cree.statusCode).toBe(201);
    expect(cree.json().societes.map((s: { code: string }) => s.code)).toEqual(["IT"]);
    const liste = (await admin.req("GET", "/api/utilisateurs")).json() as { identifiant: string; societes: { code: string }[] }[];
    expect(liste.find((u) => u.identifiant === "thibaud")!.societes.map((s) => s.code)).toEqual(["IT", "GL"]);

    const paul = navigateur();
    await paul.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "Provisoire-1234" });
    expect((await paul.req("POST", "/api/auth/mot-de-passe", { actuel: "Provisoire-1234", nouveau: "Bureau-Niort-2027" })).statusCode).toBe(204);
    expect((await paul.req("GET", "/api/societes")).json().map((s: { code: string }) => s.code)).toEqual(["IT"]);
    const refus = await paul.req("POST", "/api/session/societe", { societeId: B });
    expect(refus.statusCode).toBe(403);
    expect((await paul.req("GET", "/api/societe")).json()).toMatchObject({ id: A });
    expect((await paul.req("GET", "/api/admin/societes")).statusCode).toBe(403);

    // L'administrateur lui ouvre B, puis la lui retire : il revient sur A.
    expect((await admin.req("PUT", `/api/utilisateurs/${cree.json().id}`, { societeIds: [A, B] })).json().societes).toHaveLength(2);
    expect((await paul.req("POST", "/api/session/societe", { societeId: B })).statusCode).toBe(200);
    expect((await paul.req("GET", "/api/societe")).json()).toMatchObject({ id: B });
    expect((await admin.req("PUT", `/api/utilisateurs/${cree.json().id}`, { societeIds: [] })).statusCode).toBe(400);
    expect((await admin.req("PUT", `/api/utilisateurs/${cree.json().id}`, { societeIds: [A] })).statusCode).toBe(200);
    expect((await paul.req("GET", "/api/societe")).json()).toMatchObject({ id: A });
  });
});
