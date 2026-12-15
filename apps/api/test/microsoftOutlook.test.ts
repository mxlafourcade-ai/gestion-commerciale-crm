// RDV placé dans Outlook puis mis à jour : les invités et la description d'Outlook sont conservés,
// et le compte rendu interne ne part pas dans l'invitation envoyée au client.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";

process.env.CLE_CHIFFREMENT = randomBytes(32).toString("base64");
process.env.MICROSOFT_TENANT_ID = "tenant-test";
process.env.MICROSOFT_CLIENT_ID = "client-test";
process.env.MICROSOFT_CLIENT_SECRET = "secret-test";
process.env.URL_PUBLIQUE = "https://gestion.exemple.fr";

const { construireApp } = await import("../src/app.js");
const { premiereSociete } = await import("../src/societes.js");
const { hacherMotDePasse } = await import("../src/auth/motDePasse.js");
const { ServiceMicrosoft } = await import("../src/microsoft/graph.js");

const prisma = new PrismaClient();
type Invite = { emailAddress: { address: string; name?: string }; type?: string };
const appels: { url: string; methode: string; corps: Record<string, unknown> | null }[] = [];
let invitesOutlook: Invite[] = [];
const fauxGraph: typeof fetch = async (entree, init) => {
  const url = String(entree);
  const methode = init?.method ?? "GET";
  const corps = typeof init?.body === "string" && !url.includes("/token") ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  appels.push({ url, methode, corps });
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
  if (url.includes("/oauth2/v2.0/token")) return json({ access_token: "jeton", refresh_token: "renouvellement", expires_in: 3600 });
  if (url.endsWith("/me?$select=mail,userPrincipalName")) return json({ mail: "paul@groupe-lafourcade.com" });
  if (url.endsWith("/me/events") && methode === "POST") {
    invitesOutlook = (corps!.attendees as Invite[]) ?? [];
    return json({ id: "evt-1", webLink: "https://outlook/evt-1", onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" } });
  }
  if (url.includes("/me/events/evt-1?$select=attendees")) return json({ attendees: invitesOutlook });
  if (url.endsWith("/me/events/evt-1") && methode === "PATCH") {
    if (corps!.attendees) invitesOutlook = corps!.attendees as Invite[];
    return json({ id: "evt-1", webLink: "https://outlook/evt-1", onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" } });
  }
  return new Response(JSON.stringify({ error: { code: "NotFound" } }), { status: 404 });
};
const app = construireApp(prisma, { fetchMicrosoft: fauxGraph, ia: { proposer: async () => { throw new Error("non utilisé"); } } });
let cookie = "";
const req = (method: "GET" | "POST", url: string, payload?: unknown) => app.inject({ method, url, payload: payload as object, headers: { cookie } });
let activiteId = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "EtatConnexionMicrosoft","CompteMicrosoft","PropositionLigne","SessionRDV","Activite","Opportunite","Session","Utilisateur","Contact","Tiers","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  const societe = await premiereSociete(prisma); // Paul travaille dans la première société
  const paul = await prisma.utilisateur.create({ data: { identifiant: "paul", nom: "Paul", role: "COMMERCIAL", droits: ["clients", "ventes"], motDePasse: await hacherMotDePasse("Bureau-2027-paul!"), doitChangerMotDePasse: false, societes: { connect: { id: societe.id } } } });
  const r = await app.inject({ method: "POST", url: "/api/auth/connexion", payload: { identifiant: "paul", motDePasse: "Bureau-2027-paul!" } });
  cookie = `session=${r.cookies.find((c) => c.name === "session")!.value}`;
  await new ServiceMicrosoft(prisma, fauxGraph).relier(paul.id, "code", "verificateur");
  const client = (await req("POST", "/api/clients", { code: "CL00009", raisonSociale: "SFP" })).json().id;
  const contact = await prisma.contact.create({ data: { tiersId: client, nom: "Claire Dubois", email: "claire@sfp.fr" } });
  activiteId = (await req("POST", "/api/activites", { type: "RDV", tiersId: client, contactId: contact.id, objet: "Écrans", date: "2026-12-15T09:00:00Z", compteRendu: "Budget serré, client hésitant." })).json().id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("RDV dans Outlook", () => {
  it("invite le contact sans lui envoyer le compte rendu interne", async () => {
    const r = await req("POST", `/api/activites/${activiteId}/outlook`, { teams: true, inviterContact: true });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ outlookEventId: "evt-1", teamsJoinUrl: "https://teams.microsoft.com/l/meetup-join/abc", lieu: "Teams", lienOutlook: "https://outlook/evt-1" });
    const creation = appels.find((a) => a.methode === "POST" && a.url.endsWith("/me/events"))!.corps!;
    expect(creation.attendees).toEqual([{ emailAddress: { address: "claire@sfp.fr", name: "Claire Dubois" }, type: "required" }]);
    expect(JSON.stringify(creation)).not.toContain("hésitant");
  });

  it("met à jour sans retirer les invités ni écraser la description d'Outlook", async () => {
    invitesOutlook.push({ emailAddress: { address: "direction@sfp.fr", name: "Direction" }, type: "required" }); // ajouté dans Outlook
    appels.length = 0;
    expect((await req("POST", `/api/activites/${activiteId}/outlook`, { teams: true, inviterContact: false })).statusCode).toBe(200);
    const maj = appels.find((a) => a.methode === "PATCH")!.corps!;
    expect(maj).not.toHaveProperty("attendees");
    expect(maj).not.toHaveProperty("body");
    expect(maj).toMatchObject({ start: { dateTime: "2026-12-15T09:00:00.000" }, isOnlineMeeting: true });
    // Le contact déjà invité : rien à ajouter
    appels.length = 0;
    await req("POST", `/api/activites/${activiteId}/outlook`, { teams: true, inviterContact: true });
    expect(appels.find((a) => a.methode === "PATCH")!.corps).not.toHaveProperty("attendees");
    expect(invitesOutlook.map((i) => i.emailAddress.address)).toEqual(["claire@sfp.fr", "direction@sfp.fr"]);
  });

  it("ajoute un nouvel invité à ceux d'Outlook", async () => {
    const paul = await prisma.utilisateur.findUniqueOrThrow({ where: { identifiant: "paul" } });
    await new ServiceMicrosoft(prisma, fauxGraph).enregistrerEvenement(
      paul.id,
      { objet: "RDV", debut: new Date("2026-12-15T09:00:00Z"), dureeMinutes: 60, lieu: null, description: "ne doit pas partir", teams: false, participants: [{ nom: "Marc", email: "MARC@sfp.fr" }, { nom: "Claire", email: "Claire@SFP.fr" }] },
      "evt-1",
    );
    expect(invitesOutlook.map((i) => i.emailAddress.address)).toEqual(["claire@sfp.fr", "direction@sfp.fr", "MARC@sfp.fr"]);
    expect(appels.at(-1)!.corps).not.toHaveProperty("body");
  });
});
