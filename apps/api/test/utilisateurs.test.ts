import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { droitRequis, problemeMotDePasse } from "../src/domain/droits.js";
import { hacherMotDePasse, verifierMotDePasse } from "../src/auth/motDePasse.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { ia: { proposer: async () => { throw new Error("non utilisé"); } } });

/** Petit navigateur : garde le cookie de session entre les requêtes. */
function navigateur() {
  let cookie = "";
  const req = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) => {
    const r = await app.inject({ method, url, payload: payload as object, headers: cookie ? { cookie } : {} });
    const pose = r.cookies.find((c) => c.name === "session");
    if (pose) cookie = pose.value ? `session=${pose.value}` : "";
    return r;
  };
  return { req, get cookie() { return cookie; } };
}

const MDP_ADMIN = "Lafourcade-2027!";
const MDP_PROVISOIRE = "Provisoire-1234";
const admin = navigateur();
let idPaul = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Session","Utilisateur","JournalAudit","Contact","Tiers" RESTART IDENTITY CASCADE`);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("règles", () => {
  it("droit exigé par route", () => {
    expect(droitRequis("GET", "/api/clients")).toBeNull();
    expect(droitRequis("POST", "/api/clients/import")).toBe("clients");
    expect(droitRequis("PUT", "/api/pieces/x")).toBe("ventes");
    expect(droitRequis("POST", "/api/pieces/x/valider")).toBe("facturation");
    expect(droitRequis("POST", "/api/pieces/x/preparations")).toBe("stock");
    expect(droitRequis("POST", "/api/stock/receptions")).toBe("stock");
    expect(droitRequis("GET", "/api/comptabilite/exports")).toBe("comptabilite");
    expect(droitRequis("GET", "/api/utilisateurs")).toBe("administration");
    expect(droitRequis("POST", "/api/inconnue")).toBe("administration");
    expect(droitRequis("POST", "/api/rdv/x/analyser")).toBe("ventes");
    expect(droitRequis("GET", "/api/opportunites")).toBeNull();
  });
  it("mot de passe", async () => {
    expect(problemeMotDePasse("court1!", "paul")).toMatch(/12/);
    expect(problemeMotDePasse("seulementdeslettres", "paul")).toMatch(/chiffre/);
    expect(problemeMotDePasse("paul-2027-bureau", "paul")).toMatch(/identifiant/);
    expect(problemeMotDePasse(MDP_ADMIN, "thibaud")).toBeNull();
    const h = await hacherMotDePasse("Été-2027-secret");
    expect(h).not.toContain("Été");
    expect(await verifierMotDePasse("Été-2027-secret", h)).toBe(true);
    expect(await verifierMotDePasse("Ete-2027-secret", h)).toBe(false);
  });
});

describe("connexion et gestion des utilisateurs", () => {
  it("refuse l'API sans session", async () => {
    expect((await app.inject({ method: "GET", url: "/api/clients" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/sante" })).statusCode).toBe(200);
  });

  it("crée le premier administrateur, une seule fois", async () => {
    expect((await admin.req("GET", "/api/auth/etat")).json()).toMatchObject({ initialise: false, utilisateur: null });
    expect((await admin.req("POST", "/api/auth/initialisation", { identifiant: "thibaud", nom: "Thibaud", motDePasse: "trop court" })).statusCode).toBe(400);
    const r = await admin.req("POST", "/api/auth/initialisation", { identifiant: "Thibaud", nom: "Thibaud", motDePasse: MDP_ADMIN });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ identifiant: "thibaud", role: "ADMINISTRATEUR" });
    expect(r.json().motDePasse).toBeUndefined();
    const cookie = r.cookies.find((c) => c.name === "session")!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/api" });
    expect((await navigateur().req("POST", "/api/auth/initialisation", { identifiant: "pirate", nom: "X", motDePasse: MDP_ADMIN })).statusCode).toBe(409);
    expect((await admin.req("GET", "/api/clients")).statusCode).toBe(200);
  });

  it("crée un commercial avec mot de passe provisoire et les droits de son rôle", async () => {
    const r = await admin.req("POST", "/api/utilisateurs", { identifiant: "paul", nom: "Paul Martin", role: "COMMERCIAL", motDePasse: MDP_PROVISOIRE });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ droits: ["clients", "catalogue", "ventes"], doitChangerMotDePasse: true });
    idPaul = r.json().id;
    expect((await admin.req("POST", "/api/utilisateurs", { identifiant: "paul", nom: "Autre", role: "LECTURE", motDePasse: MDP_PROVISOIRE })).statusCode).toBe(409);
    const liste = (await admin.req("GET", "/api/utilisateurs")).json();
    expect(liste).toHaveLength(2);
    expect(JSON.stringify(liste)).not.toContain("scrypt");
  });

  it("oblige à changer le mot de passe provisoire, puis applique les droits", async () => {
    const paul = navigateur();
    expect((await paul.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: MDP_PROVISOIRE })).statusCode).toBe(200);
    expect((await paul.req("GET", "/api/clients")).statusCode).toBe(403);
    expect((await paul.req("POST", "/api/auth/mot-de-passe", { actuel: "faux", nouveau: "Paul-Bureau-2027" })).statusCode).toBe(400);
    expect((await paul.req("POST", "/api/auth/mot-de-passe", { actuel: MDP_PROVISOIRE, nouveau: "Bureau-Niort-2027" })).statusCode).toBe(204);
    expect((await paul.req("GET", "/api/clients")).statusCode).toBe(200);
    const creation = await paul.req("POST", "/api/clients", { code: "CL09999", raisonSociale: "CLIENT DE PAUL" });
    expect(creation.statusCode).toBe(201);
    const refus = await paul.req("POST", "/api/stock/receptions", {});
    expect(refus.statusCode).toBe(403);
    expect(refus.json().message).toMatch(/Stock/);
    expect((await paul.req("GET", "/api/utilisateurs")).statusCode).toBe(403);
    expect((await paul.req("GET", "/api/comptabilite/exports")).statusCode).toBe(403);
    // le journal d'audit nomme l'auteur réel
    const j = await prisma.journalAudit.findFirst({ where: { objet: "Tiers" }, orderBy: { id: "desc" } });
    expect(j?.utilisateur).toBe("paul");
  });

  it("bloque le compte après 5 erreurs, l'administrateur le débloque", async () => {
    const x = navigateur();
    for (let i = 0; i < 5; i++) expect((await x.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "mauvais-mot-2027" })).statusCode).toBe(401);
    expect((await x.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "Bureau-Niort-2027" })).statusCode).toBe(423);
    expect((await admin.req("PUT", `/api/utilisateurs/${idPaul}`, { debloquer: true })).statusCode).toBe(200);
    expect((await x.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "Bureau-Niort-2027" })).statusCode).toBe(200);
    expect((await x.req("POST", "/api/auth/connexion", { identifiant: "inconnu", motDePasse: "Bureau-Niort-2027" })).json().message).toBe("Identifiant ou mot de passe incorrect.");
  });

  it("change les droits, désactive, et protège le dernier administrateur", async () => {
    const paul = navigateur();
    await paul.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "Bureau-Niort-2027" });
    expect((await admin.req("PUT", `/api/utilisateurs/${idPaul}`, { droits: ["clients", "stock"] })).json().droits).toEqual(["clients", "stock"]);
    expect((await admin.req("PUT", `/api/utilisateurs/${idPaul}`, { nom: "Paul M." })).json()).toMatchObject({ nom: "Paul M.", droits: ["clients", "stock"], role: "COMMERCIAL" });
    expect((await admin.req("PUT", `/api/utilisateurs/${idPaul}`, { role: "LOGISTIQUE" })).json().droits).toEqual(["stock"]);
    expect((await admin.req("PUT", `/api/utilisateurs/${idPaul}`, { actif: false })).statusCode).toBe(200);
    expect((await paul.req("GET", "/api/clients")).statusCode).toBe(401);
    expect((await paul.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "Bureau-Niort-2027" })).statusCode).toBe(401);
    const moi = (await admin.req("GET", "/api/auth/etat")).json().utilisateur.id;
    expect((await admin.req("PUT", `/api/utilisateurs/${moi}`, { actif: false })).statusCode).toBe(409);
    expect((await admin.req("PUT", `/api/utilisateurs/${moi}`, { role: "LECTURE" })).statusCode).toBe(409);
  });

  it("réinitialise un mot de passe et déconnecte", async () => {
    await admin.req("PUT", `/api/utilisateurs/${idPaul}`, { actif: true });
    expect((await admin.req("POST", `/api/utilisateurs/${idPaul}/mot-de-passe`, { motDePasse: "Nouveau-Provisoire-1" })).statusCode).toBe(204);
    const paul = navigateur();
    expect((await paul.req("POST", "/api/auth/connexion", { identifiant: "paul", motDePasse: "Nouveau-Provisoire-1" })).json().doitChangerMotDePasse).toBe(true);
    expect((await paul.req("POST", "/api/auth/deconnexion")).statusCode).toBe(204);
    expect((await paul.req("GET", "/api/auth/etat")).json().utilisateur).toBeNull();
  });
});
