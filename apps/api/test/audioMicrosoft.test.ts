import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";

process.env.CLE_CHIFFREMENT = randomBytes(32).toString("base64");
process.env.AUDIO_DIR = await mkdtemp(join(tmpdir(), "audio-test-"));
process.env.MICROSOFT_TENANT_ID = "tenant-test";
process.env.MICROSOFT_CLIENT_ID = "client-test";
process.env.MICROSOFT_CLIENT_SECRET = "secret-test";
process.env.URL_PUBLIQUE = "https://gestion.exemple.fr";

const { construireApp } = await import("../src/app.js");
const { chiffrer, dechiffrer } = await import("../src/securite/chiffrement.js");
const { miseEnFormeSegments, TranscripteurHttp } = await import("../src/ia/transcription.js");
const { purgerAudiosAnciens } = await import("../src/audioStore.js");

const prisma = new PrismaClient();
const appels: { url: string; init?: RequestInit }[] = [];
const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Claire Dubois>Il nous faut cinq écrans.</v>\n";
const fauxGraph: typeof fetch = async (entree, init) => {
  const url = String(entree);
  appels.push({ url, init });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  if (url.includes("/oauth2/v2.0/token")) return json({ access_token: "jeton-acces", refresh_token: "jeton-renouvellement", expires_in: 3600 });
  if (url.endsWith("/me?$select=mail,userPrincipalName")) return json({ mail: "paul@groupe-lafourcade.com" });
  if (url.endsWith("/me/events") && init?.method === "POST") return json({ id: "evt-1", webLink: "https://outlook/evt-1", onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" } });
  if (url.includes("/me/onlineMeetings?$filter=")) return json({ value: [{ id: "reunion-1" }] });
  if (url.endsWith("/me/onlineMeetings/reunion-1/transcripts")) return json({ value: [{ id: "t1", createdDateTime: "2026-12-14T10:00:00Z" }, { id: "t2", createdDateTime: "2026-12-14T11:00:00Z" }] });
  if (url.endsWith("/transcripts/t2/content")) return new Response(VTT, { status: 200 });
  if (url.includes("/me/calendarView")) return json({ value: [{ id: "evt-1", subject: "RDV SFP", start: { dateTime: "2026-12-15T09:00:00.0000000" }, end: { dateTime: "2026-12-15T10:00:00.0000000" }, attendees: [] }] });
  return json({ error: { code: "NotFound" } }, 404);
};
const transcrits: { type: string; octets: number }[] = [];
const app = construireApp(prisma, {
  sansAuthentification: true,
  fetchMicrosoft: fauxGraph,
  transcripteur: { nom: "faux", transcrire: async (audio, type) => { transcrits.push({ type, octets: audio.length }); return "Interlocuteur 1 : Bonjour."; } },
  analyseur: { modele: "faux", analyser: async () => ({ synthese: { contexte: "x", besoins: [], contraintes: { budget: null, delai: null, existant: null }, decideurs: [], objections: [], prochainesEtapes: [] }, lignes: [] }) },
  ia: { proposer: async () => { throw new Error("non utilisé"); } },
});
const post = (url: string, payload: unknown = {}) => app.inject({ method: "POST", url, payload: payload as object });
let sessionId = "";
let rdvId = "";
let paulId = "";

function multipart(nom: string, type: string, contenu: Buffer) {
  const b = "----limite";
  const debut = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="audio"; filename="${nom}"\r\nContent-Type: ${type}\r\n\r\n`);
  return { payload: Buffer.concat([debut, contenu, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { "content-type": `multipart/form-data; boundary=${b}` } };
}

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "EtatConnexionMicrosoft","CompteMicrosoft","PropositionLigne","SessionRDV","Activite","Opportunite","Session","Utilisateur","Contact","Tiers","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  const client = (await post("/api/clients", { code: "CL00003", raisonSociale: "SFP" })).json().id;
  rdvId = (await post("/api/activites", { type: "RDV", tiersId: client, objet: "RDV écrans", date: "2026-12-15T09:00:00Z" })).json().id;
  sessionId = (await post(`/api/activites/${rdvId}/rdv`, { consentement: "ACCORD_ORAL", consentementPersonne: "Claire Dubois" })).json().id;
  paulId = (await prisma.utilisateur.create({ data: { identifiant: "paul", nom: "Paul", role: "COMMERCIAL", droits: ["ventes"], motDePasse: "x" } })).id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("chiffrement et transcription", () => {
  it("chiffre et déchiffre, détecte une altération", () => {
    const c = chiffrer(Buffer.from("secret"));
    expect(c.includes(Buffer.from("secret"))).toBe(false);
    expect(dechiffrer(c).toString()).toBe("secret");
    c[c.length - 1] ^= 1;
    expect(() => dechiffrer(c)).toThrow();
  });
  it("met en forme les interlocuteurs", () => {
    expect(miseEnFormeSegments([{ text: "Bonjour", speaker_id: "speaker_7" }, { text: "ça va ?", speaker_id: "speaker_7" }, { text: "Oui.", speaker_id: "speaker_2" }], "")).toBe("Interlocuteur 1 : Bonjour ça va ?\nInterlocuteur 2 : Oui.");
    expect(miseEnFormeSegments([], " texte seul ")).toBe("texte seul");
  });
  it("appelle le service de transcription en français avec diarisation", async () => {
    let corps: FormData | null = null;
    const t = new TranscripteurHttp("https://api.mistral.ai/v1/audio/transcriptions", "cle", "voxtral-mini-latest", "Mistral", async (_u, init) => { corps = init!.body as FormData; return new Response(JSON.stringify({ text: "Bonjour", segments: [{ text: "Bonjour", speaker_id: "s1" }] })); });
    expect(await t.transcrire(Buffer.from("audio"), "audio/webm", "rdv.webm")).toBe("Interlocuteur 1 : Bonjour");
    expect(corps!.get("language")).toBe("fr");
    expect(corps!.get("diarize")).toBe("true");
    const refus = new TranscripteurHttp("u", "cle", "m", "M", async () => new Response("", { status: 401 }));
    await expect(refus.transcrire(Buffer.from("a"), "audio/webm", "x")).rejects.toThrow(/MISTRAL_API_KEY/);
  });
});

describe("enregistrement audio", () => {
  it("stocke l'audio chiffré, le transcrit, puis le purge à l'analyse", async () => {
    const audio = randomBytes(5000);
    expect((await app.inject({ method: "POST", url: `/api/rdv/${sessionId}/audio`, ...multipart("rdv.exe", "application/x-msdownload", audio) })).statusCode).toBe(400);
    const r = await app.inject({ method: "POST", url: `/api/rdv/${sessionId}/audio`, ...multipart("rdv.webm", "audio/webm", audio) });
    expect(r.statusCode).toBe(201);
    const fichiers = await readdir(process.env.AUDIO_DIR!);
    expect(fichiers).toHaveLength(1);
    expect((await readFile(join(process.env.AUDIO_DIR!, fichiers[0]))).includes(audio.subarray(0, 64))).toBe(false); // chiffré sur disque
    const t = await post(`/api/rdv/${sessionId}/transcrire`);
    expect(t.json()).toEqual({ texte: "Interlocuteur 1 : Bonjour.", service: "faux" });
    expect(transcrits[0]).toEqual({ type: "audio/webm", octets: 5000 });
    const a = await post(`/api/rdv/${sessionId}/analyser`, { source: "TRANSCRIPTION_AUTRE", texte: "Interlocuteur 1 : Bonjour, il nous faut des écrans." });
    expect(a.json()).toMatchObject({ audioFichier: null });
    expect(a.json().audioPurgeLe).toBeTruthy();
    expect(await readdir(process.env.AUDIO_DIR!)).toHaveLength(0);
    expect((await post(`/api/rdv/${sessionId}/transcrire`)).statusCode).toBe(409);
  });

  it("refuse l'audio sans accord et purge les enregistrements oubliés", async () => {
    const client = (await prisma.tiers.findFirstOrThrow()).id;
    const rdv = (await post("/api/activites", { type: "RDV", tiersId: client, objet: "RDV refus", date: "2026-12-15T09:00:00Z" })).json().id;
    const refus = (await post(`/api/activites/${rdv}/rdv`, { consentement: "REFUS", consentementPersonne: "M. X" })).json().id;
    expect((await app.inject({ method: "POST", url: `/api/rdv/${refus}/audio`, ...multipart("rdv.webm", "audio/webm", randomBytes(5000)) })).statusCode).toBe(409);
    const rdv2 = (await post("/api/activites", { type: "RDV", tiersId: client, objet: "RDV oublié", date: "2026-12-15T09:00:00Z" })).json().id;
    const s2 = (await post(`/api/activites/${rdv2}/rdv`, { consentement: "ACCORD_ECRIT", consentementPersonne: "Mme Y" })).json().id;
    await app.inject({ method: "POST", url: `/api/rdv/${s2}/audio`, ...multipart("rdv.ogg", "audio/ogg", randomBytes(5000)) });
    expect(await purgerAudiosAnciens(prisma)).toBe(0);
    expect(await purgerAudiosAnciens(prisma, new Date(Date.now() + 73 * 3600_000))).toBe(1);
    expect(await readdir(process.env.AUDIO_DIR!)).toHaveLength(0);
  });
});

describe("Microsoft 365", () => {
  it("relie un compte par la page de connexion Microsoft (PKCE, état à usage unique, jeton chiffré)", async () => {
    // Simule l'utilisateur connecté en créant l'état comme le ferait /api/microsoft/connexion.
    const { ServiceMicrosoft, pkce } = await import("../src/microsoft/graph.js");
    const ms = new ServiceMicrosoft(prisma, fauxGraph);
    const { verificateur, defi } = pkce();
    const url = new URL(ms.urlAutorisation("etat-1", defi));
    expect(url.hostname).toBe("login.microsoftonline.com");
    expect(url.searchParams.get("redirect_uri")).toBe("https://gestion.exemple.fr/api/microsoft/retour");
    expect(url.searchParams.get("scope")).toContain("OnlineMeetingTranscript.Read.All");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    await prisma.etatConnexionMicrosoft.create({ data: { id: "etat-1", utilisateurId: paulId, verificateur, expire: new Date(Date.now() + 60_000) } });
    const retour = await app.inject({ method: "GET", url: "/api/microsoft/retour?code=code-1&state=etat-1" });
    expect(retour.statusCode).toBe(302);
    expect(retour.headers.location).toBe("https://gestion.exemple.fr/parametres/microsoft?resultat=ok");
    const compte = await prisma.compteMicrosoft.findUniqueOrThrow({ where: { utilisateurId: paulId } });
    expect(compte.email).toBe("paul@groupe-lafourcade.com");
    expect(compte.jetonRenouvellement).not.toContain("jeton-renouvellement");
    const echange = appels.find((a) => a.url.includes("/token"))!;
    expect(String(echange.init!.body)).toContain(`code_verifier=${verificateur}`);
    // l'état ne sert qu'une fois
    const rejeu = await app.inject({ method: "GET", url: "/api/microsoft/retour?code=code-1&state=etat-1" });
    expect(rejeu.headers.location).toContain(encodeURIComponent("Liaison expirée"));
  });

  it("crée le RDV dans Outlook avec Teams, liste l'agenda et récupère la transcription", async () => {
    const { ServiceMicrosoft } = await import("../src/microsoft/graph.js");
    const ms = new ServiceMicrosoft(prisma, fauxGraph);
    const ev = await ms.enregistrerEvenement(paulId, { objet: "RDV", debut: new Date("2026-12-15T09:00:00Z"), dureeMinutes: 60, lieu: null, description: null, teams: true, participants: [{ nom: "Claire", email: "claire@client.fr" }] });
    expect(ev).toEqual({ eventId: "evt-1", lienOutlook: "https://outlook/evt-1", teamsJoinUrl: "https://teams.microsoft.com/l/meetup-join/abc" });
    const creation = JSON.parse(String(appels.find((a) => a.url.endsWith("/me/events"))!.init!.body));
    expect(creation).toMatchObject({ isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness", start: { dateTime: "2026-12-15T09:00:00.000", timeZone: "UTC" }, end: { dateTime: "2026-12-15T10:00:00.000" } });
    const agenda = await ms.agenda(paulId, new Date("2026-12-15"), new Date("2026-12-16"));
    expect(agenda[0].debut.toISOString()).toBe("2026-12-15T09:00:00.000Z");
    expect(await ms.transcriptionTeams(paulId, "https://teams.microsoft.com/l/meetup-join/abc")).toBe(VTT);
    const contenu = appels.find((a) => a.url.endsWith("/transcripts/t2/content"))!;
    expect((contenu.init!.headers as Record<string, string>).Accept).toBe("text/vtt");
  });

  it("explique quand Microsoft 365 n'est pas relié", async () => {
    const r = await app.inject({ method: "GET", url: "/api/microsoft/etat" });
    expect(r.statusCode).toBe(401); // sans utilisateur connecté (tests sans authentification)
  });
});
