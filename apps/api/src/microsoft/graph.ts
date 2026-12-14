// Microsoft 365 par Microsoft Graph, en autorisation déléguée : chaque utilisateur relie son propre compte.
// Agenda Outlook (rendez-vous avec lien Teams) et transcriptions des réunions Teams.
import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { chiffrerTexte, dechiffrerTexte } from "../securite/chiffrement.js";

export const PORTEES = ["openid", "profile", "email", "offline_access", "User.Read", "Calendars.ReadWrite", "OnlineMeetings.Read", "OnlineMeetingTranscript.Read.All"];
const GRAPH = "https://graph.microsoft.com/v1.0";

export class MicrosoftNonConfigure extends Error {
  constructor() {
    super("Microsoft 365 n'est pas configuré : renseignez MICROSOFT_TENANT_ID, MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET et URL_PUBLIQUE (voir deploiement/MICROSOFT-365.md).");
  }
}
export class MicrosoftNonRelie extends Error {
  constructor() {
    super("Votre compte Microsoft 365 n'est pas relié : Paramètres > Microsoft 365 > Relier mon compte.");
  }
}
export class ErreurMicrosoft extends Error {
  constructor(message: string, readonly statut: number) {
    super(message);
  }
}

export function configMicrosoft() {
  const tenant = process.env.MICROSOFT_TENANT_ID;
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const secret = process.env.MICROSOFT_CLIENT_SECRET;
  const urlPublique = (process.env.URL_PUBLIQUE ?? "").replace(/\/$/, "");
  return { configure: !!(tenant && clientId && secret && urlPublique), tenant, clientId, secret, urlPublique, redirection: `${urlPublique}/api/microsoft/retour` };
}

/** PKCE : vérificateur aléatoire et son défi SHA-256. */
export function pkce() {
  const verificateur = randomBytes(32).toString("base64url");
  return { verificateur, defi: createHash("sha256").update(verificateur).digest("base64url") };
}

export interface EvenementOutlook {
  objet: string;
  debut: Date;
  dureeMinutes: number;
  lieu: string | null;
  description: string | null;
  teams: boolean;
  participants: { nom: string; email: string }[];
}

export class ServiceMicrosoft {
  private jetons = new Map<string, { jeton: string; expire: number }>();
  constructor(private prisma: PrismaClient, private fetchFn: typeof fetch = fetch) {}

  urlAutorisation(state: string, defi: string): string {
    const c = configMicrosoft();
    if (!c.configure) throw new MicrosoftNonConfigure();
    const p = new URLSearchParams({ client_id: c.clientId!, response_type: "code", redirect_uri: c.redirection, response_mode: "query", scope: PORTEES.join(" "), state, code_challenge: defi, code_challenge_method: "S256", prompt: "select_account" });
    return `https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/authorize?${p}`;
  }

  private async jetonDepuis(params: Record<string, string>) {
    const c = configMicrosoft();
    if (!c.configure) throw new MicrosoftNonConfigure();
    const r = await this.fetchFn(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.clientId!, client_secret: c.secret!, scope: PORTEES.join(" "), ...params }),
    });
    const json = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!r.ok || !json.access_token) {
      if (json.error === "invalid_grant") throw new ErreurMicrosoft("La liaison avec Microsoft 365 a expiré ou a été révoquée : reliez à nouveau votre compte.", 401);
      if (json.error === "consent_required" || /AADSTS65001/.test(json.error_description ?? "")) throw new ErreurMicrosoft("L'administrateur Microsoft 365 du Groupe doit d'abord accorder le consentement à l'application (voir le guide).", 403);
      throw new ErreurMicrosoft(`Microsoft 365 a refusé la connexion (${json.error ?? r.status}).`, 502);
    }
    return json as { access_token: string; refresh_token?: string; expires_in?: number };
  }

  /** Fin de la connexion : échange du code, lecture de l'adresse, enregistrement du jeton chiffré. */
  async relier(utilisateurId: string, code: string, verificateur: string) {
    const c = configMicrosoft();
    const t = await this.jetonDepuis({ grant_type: "authorization_code", code, redirect_uri: c.redirection, code_verifier: verificateur });
    if (!t.refresh_token) throw new ErreurMicrosoft("Microsoft 365 n'a pas fourni d'accès durable (offline_access manquant).", 502);
    this.jetons.set(utilisateurId, { jeton: t.access_token, expire: Date.now() + (t.expires_in ?? 3600) * 1000 - 60_000 });
    const moi = (await this.appel(utilisateurId, "/me?$select=mail,userPrincipalName")) as { mail?: string; userPrincipalName?: string };
    const email = moi.mail ?? moi.userPrincipalName ?? "?";
    const jetonRenouvellement = chiffrerTexte(t.refresh_token);
    await this.prisma.compteMicrosoft.upsert({ where: { utilisateurId }, create: { utilisateurId, email, jetonRenouvellement }, update: { email, jetonRenouvellement } });
    return email;
  }

  async delier(utilisateurId: string) {
    this.jetons.delete(utilisateurId);
    await this.prisma.compteMicrosoft.deleteMany({ where: { utilisateurId } });
  }

  private async jetonAcces(utilisateurId: string): Promise<string> {
    const cache = this.jetons.get(utilisateurId);
    if (cache && cache.expire > Date.now()) return cache.jeton;
    const compte = await this.prisma.compteMicrosoft.findUnique({ where: { utilisateurId } });
    if (!compte) throw new MicrosoftNonRelie();
    const t = await this.jetonDepuis({ grant_type: "refresh_token", refresh_token: dechiffrerTexte(compte.jetonRenouvellement) });
    if (t.refresh_token) await this.prisma.compteMicrosoft.update({ where: { utilisateurId }, data: { jetonRenouvellement: chiffrerTexte(t.refresh_token) } });
    this.jetons.set(utilisateurId, { jeton: t.access_token, expire: Date.now() + (t.expires_in ?? 3600) * 1000 - 60_000 });
    return t.access_token;
  }

  /** Appel Graph ; renvoie le JSON, ou le texte si `texte` est demandé. */
  async appel(utilisateurId: string, chemin: string, init: { method?: string; body?: unknown; accept?: string; texte?: boolean } = {}): Promise<unknown> {
    const jeton = await this.jetonAcces(utilisateurId);
    const r = await this.fetchFn(chemin.startsWith("https://") ? chemin : `${GRAPH}${chemin}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${jeton}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.accept ? { Accept: init.accept } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    if (!r.ok) {
      const corps = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string; innerError?: { code?: string } } };
      const code = corps.error?.innerError?.code ?? corps.error?.code ?? "";
      if (code === "GraphAccessToTranscriptsDisabled") throw new ErreurMicrosoft("L'accès aux transcriptions par API est désactivé dans Teams : à activer par l'administrateur Teams du Groupe.", 403);
      if (code === "SpeakerAttributionNotAllowed") throw new ErreurMicrosoft("Teams interdit l'attribution des interlocuteurs dans les transcriptions : à autoriser par l'administrateur Teams.", 403);
      if (r.status === 401) { this.jetons.delete(utilisateurId); throw new ErreurMicrosoft("Accès Microsoft 365 refusé : reliez à nouveau votre compte.", 401); }
      if (r.status === 403) throw new ErreurMicrosoft("Microsoft 365 refuse l'accès à cette ressource (droits de l'application ou de votre compte).", 403);
      if (r.status === 404) throw new ErreurMicrosoft("Élément introuvable dans Microsoft 365.", 404);
      throw new ErreurMicrosoft(`Microsoft 365 a répondu ${r.status} ${corps.error?.message ?? ""}`.trim(), 502);
    }
    if (r.status === 204) return null;
    return init.texte ? r.text() : r.json();
  }

  /**
   * Crée (ou met à jour) l'événement Outlook d'un RDV ; avec Teams, renvoie le lien de la réunion.
   * En mise à jour, la description et les participants déjà présents dans Outlook sont conservés
   * (les participants demandés sont ajoutés) : sinon Outlook retirerait les invités et leur enverrait une annulation.
   */
  async enregistrerEvenement(utilisateurId: string, e: EvenementOutlook, eventId?: string | null) {
    const fin = new Date(e.debut.getTime() + e.dureeMinutes * 60_000);
    const invites = (liste: { nom: string; email: string }[]) => liste.map((p) => ({ emailAddress: { address: p.email, name: p.nom }, type: "required" }));
    const corps: Record<string, unknown> = {
      subject: e.objet,
      start: { dateTime: e.debut.toISOString().replace("Z", ""), timeZone: "UTC" },
      end: { dateTime: fin.toISOString().replace("Z", ""), timeZone: "UTC" },
      ...(e.lieu && !e.teams ? { location: { displayName: e.lieu } } : {}),
      ...(e.teams ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}),
    };
    if (!eventId) {
      corps.body = { contentType: "text", content: e.description ?? "" };
      corps.attendees = invites(e.participants);
    } else if (e.participants.length) {
      type Invite = { emailAddress?: { address?: string; name?: string }; type?: string };
      const actuel = (await this.appel(utilisateurId, `/me/events/${encodeURIComponent(eventId)}?$select=attendees`)) as { attendees?: Invite[] };
      const deja = actuel.attendees ?? [];
      const nouveaux = e.participants.filter((p) => !deja.some((d) => d.emailAddress?.address?.toLowerCase() === p.email.toLowerCase()));
      if (nouveaux.length) corps.attendees = [...deja, ...invites(nouveaux)];
    }
    const ev = (await this.appel(utilisateurId, eventId ? `/me/events/${encodeURIComponent(eventId)}` : "/me/events", { method: eventId ? "PATCH" : "POST", body: corps })) as { id: string; webLink?: string; onlineMeeting?: { joinUrl?: string } | null };
    return { eventId: ev.id, lienOutlook: ev.webLink ?? null, teamsJoinUrl: ev.onlineMeeting?.joinUrl ?? null };
  }

  /** Événements de l'agenda entre deux dates (pour importer des RDV). */
  async agenda(utilisateurId: string, du: Date, au: Date) {
    const p = new URLSearchParams({ startDateTime: du.toISOString(), endDateTime: au.toISOString(), $select: "id,subject,start,end,location,isOnlineMeeting,onlineMeeting,attendees,webLink", $orderby: "start/dateTime", $top: "200" });
    const r = (await this.appel(utilisateurId, `/me/calendarView?${p}`)) as { value: { id: string; subject: string; start: { dateTime: string }; end: { dateTime: string }; location?: { displayName?: string }; isOnlineMeeting?: boolean; onlineMeeting?: { joinUrl?: string } | null; attendees?: { emailAddress: { name?: string; address?: string } }[]; webLink?: string }[] };
    // Graph renvoie l'heure UTC sans « Z » par défaut.
    const date = (s: string) => new Date(/[zZ+]/.test(s.slice(19)) ? s : `${s}Z`);
    return r.value.map((e) => ({
      id: e.id,
      objet: e.subject,
      debut: date(e.start.dateTime),
      fin: date(e.end.dateTime),
      lieu: e.location?.displayName || null,
      teamsJoinUrl: e.onlineMeeting?.joinUrl ?? null,
      participants: (e.attendees ?? []).map((a) => ({ nom: a.emailAddress.name ?? "", email: a.emailAddress.address ?? "" })),
      lienOutlook: e.webLink ?? null,
    }));
  }

  /** Transcription (WebVTT) de la réunion Teams dont on connaît le lien ; la plus récente s'il y en a plusieurs. */
  async transcriptionTeams(utilisateurId: string, joinUrl: string): Promise<string> {
    const filtre = encodeURIComponent(`JoinWebUrl eq '${joinUrl.replace(/'/g, "''")}'`);
    const reunions = (await this.appel(utilisateurId, `/me/onlineMeetings?$filter=${filtre}`)) as { value: { id: string }[] };
    const reunion = reunions.value[0];
    if (!reunion) throw new ErreurMicrosoft("Réunion Teams introuvable pour ce lien (seuls l'organisateur et les invités y ont accès).", 404);
    const t = (await this.appel(utilisateurId, `/me/onlineMeetings/${encodeURIComponent(reunion.id)}/transcripts`)) as { value: { id: string; createdDateTime: string }[] };
    if (!t.value.length) throw new ErreurMicrosoft("Aucune transcription pour cette réunion : la transcription doit être lancée dans Teams pendant la réunion, et peut mettre quelques minutes à apparaître.", 404);
    const derniere = [...t.value].sort((a, b) => b.createdDateTime.localeCompare(a.createdDateTime))[0];
    return (await this.appel(utilisateurId, `/me/onlineMeetings/${encodeURIComponent(reunion.id)}/transcripts/${encodeURIComponent(derniere.id)}/content`, { accept: "text/vtt", texte: true })) as string;
  }
}
