// Microsoft 365 (Outlook et Teams) côté écran : messages d'erreur, agenda, rapprochement des participants avec les clients.
import type { EvenementOutlook } from "../types";

// ---------- Messages d'erreur ----------

export interface DiagnosticMicrosoft {
  titre: string;
  detail: string;
  /** Proposer le lien vers Paramètres > Microsoft 365. */
  versParametres: boolean;
}

/**
 * Message clair selon la réponse de l'API (statut 0 = réseau injoignable).
 * 409 : compte non relié ou liaison expirée ; 404 : transcription ou réunion introuvable ; 403 : droits Microsoft ;
 * 503 : Microsoft 365 non configuré sur le serveur.
 */
export function diagnosticMicrosoft(statut: number, message: string, contexte: "teams" | "outlook" | "agenda"): DiagnosticMicrosoft {
  if (statut === 409 && /refusé l'enregistrement/.test(message)) return { titre: "Transcription interdite.", detail: message, versParametres: false };
  if (statut === 409)
    return { titre: "Votre compte Microsoft 365 n'est pas relié (ou la liaison a expiré).", detail: "Reliez-le une fois pour toutes dans Paramètres > Microsoft 365, puis revenez ici.", versParametres: true };
  if (statut === 404 && contexte === "teams")
    return {
      titre: "Transcription Teams pas encore disponible.",
      detail: `${message} Si la réunion vient de se terminer, réessayez dans quelques minutes, ou importez le fichier .vtt téléchargé depuis Teams.`,
      versParametres: false,
    };
  if (statut === 404) return { titre: "Élément introuvable dans Microsoft 365.", detail: message, versParametres: false };
  if (statut === 403)
    return {
      titre: "Microsoft 365 refuse l'accès.",
      detail: `${message} Seuls l'organisateur et les invités de la réunion y ont accès ; sinon, l'administrateur Microsoft 365 du Groupe doit autoriser l'application.`,
      versParametres: false,
    };
  if (statut === 503)
    return { titre: "Microsoft 365 n'est pas configuré sur le serveur.", detail: "Un administrateur doit suivre le guide deploiement/MICROSOFT-365.md.", versParametres: true };
  if (statut === 0) return { titre: "Serveur injoignable.", detail: "Vérifiez votre connexion, puis réessayez.", versParametres: false };
  if (statut === 400) return { titre: "Demande refusée.", detail: message, versParametres: false };
  return { titre: contexte === "agenda" ? "Impossible de lire l'agenda Outlook." : "Microsoft 365 n'a pas répondu correctement.", detail: `${message} Réessayez dans un moment.`, versParametres: false };
}

/** Message du retour de liaison (?resultat=) : « ok » ou le message d'erreur transmis par l'API. */
export function resultatLiaison(resultat: string | null): { succes: boolean; message: string } | null {
  if (resultat == null) return null;
  const r = resultat.trim();
  if (r === "ok") return { succes: true, message: "Votre compte Microsoft 365 est relié." };
  return { succes: false, message: r ? r.slice(0, 500) : "La liaison n'a pas abouti." };
}

// ---------- Lien Teams ----------

/**
 * Lien de réunion Teams collé par l'utilisateur, nettoyé (espaces, lien « Safe Links » d'Outlook), ou null s'il n'en est pas un.
 */
export function normaliserLienTeams(saisie: string): string | null {
  let s = saisie.trim().replace(/^<|>$/g, "");
  if (!s) return null;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  if (/\.safelinks\.protection\.outlook\.com$/i.test(url.hostname)) {
    const cible = url.searchParams.get("url");
    if (!cible) return null;
    s = cible;
    try {
      url = new URL(s);
    } catch {
      return null;
    }
  }
  if (url.protocol !== "https:") return null;
  if (!/(^|\.)teams\.microsoft\.com$/i.test(url.hostname) && !/(^|\.)teams\.live\.com$/i.test(url.hostname)) return null;
  return s;
}

// ---------- Agenda ----------

/** Période affichée : les 7 jours passés et les 14 prochains jours (journées entières, heure locale). */
export function periodeAgenda(maintenant: Date): { du: Date; au: Date } {
  const du = new Date(maintenant);
  du.setHours(0, 0, 0, 0);
  du.setDate(du.getDate() - 7);
  const au = new Date(maintenant);
  au.setHours(23, 59, 59, 999);
  au.setDate(au.getDate() + 14);
  return { du, au };
}

/** Durée en minutes, arrondie, entre 0 et 24 h (limites de l'API). */
export function dureeMinutesEvenement(debut: string, fin: string): number {
  const m = Math.round((new Date(fin).getTime() - new Date(debut).getTime()) / 60_000);
  if (!Number.isFinite(m) || m < 0) return 0;
  return Math.min(m, 24 * 60);
}

/** Corps de POST /api/activites pour créer le RDV depuis un événement Outlook. */
export function activiteDepuisEvenement(e: EvenementOutlook, tiersId: string, contactId: string | null) {
  const lieu = e.teamsJoinUrl ? "Teams" : e.lieu?.trim() ? e.lieu.trim().slice(0, 200) : null;
  return {
    type: "RDV" as const,
    tiersId,
    contactId,
    objet: (e.objet?.trim() || "Rendez-vous").slice(0, 200),
    date: new Date(e.debut).toISOString(),
    dureeMinutes: dureeMinutesEvenement(e.debut, e.fin),
    lieu,
    outlookEventId: e.id,
    teamsJoinUrl: e.teamsJoinUrl,
  };
}

/** Regroupe les événements par jour (clé AAAA-MM-JJ locale), dans l'ordre chronologique. */
export function grouperParJour<T extends { debut: string }>(evenements: T[]): { jour: string; evenements: T[] }[] {
  const tries = [...evenements].sort((a, b) => a.debut.localeCompare(b.debut));
  const groupes: { jour: string; evenements: T[] }[] = [];
  for (const e of tries) {
    const d = new Date(e.debut);
    const jour = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const g = groupes.at(-1);
    if (g?.jour === jour) g.evenements.push(e);
    else groupes.push({ jour, evenements: [e] });
  }
  return groupes;
}

// ---------- Rapprochement des participants avec les clients ----------

/** Messageries grand public : leur domaine ne désigne pas une entreprise. */
export const DOMAINES_PUBLICS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com",
  "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "mac.com", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "neuf.fr",
  "laposte.net", "bbox.fr", "numericable.fr", "aol.com", "gmx.fr", "gmx.com", "proton.me", "protonmail.com",
]);

export function domaineEmail(email: string | null | undefined): string | null {
  const m = /@([^@\s>]+)\s*$/.exec((email ?? "").trim().toLowerCase());
  return m ? m[1].replace(/\.$/, "") : null;
}

export interface ClientRapprochable {
  id: string;
  raisonSociale: string;
  emailFacturation?: string | null;
  contacts?: { id: string; nom: string; email: string | null }[];
}

export interface Rapprochement {
  tiersId: string;
  raisonSociale: string;
  contactId: string | null;
  contactNom: string | null;
  /** « contact » : adresse identique à celle d'un contact ; « domaine » : même domaine d'entreprise. */
  motif: "contact" | "domaine";
  email: string;
}

/**
 * Client proposé pour un événement, d'après les adresses des participants :
 * 1. une adresse identique à celle d'un contact (un seul client possible) ;
 * 2. sinon, un domaine d'entreprise (hors messageries publiques et domaines internes) porté par un seul client.
 * Renvoie null si rien ne correspond ou si plusieurs clients sont possibles : le choix reste alors manuel.
 */
export function rapprocherParticipants(participants: { nom: string; email: string }[], clients: ClientRapprochable[], domainesInternes: string[] = []): Rapprochement | null {
  const internes = new Set(domainesInternes.map((d) => d.toLowerCase()));
  const adresses = participants.map((p) => p.email.trim().toLowerCase()).filter((e) => e.includes("@"));

  // 1. Adresse exacte d'un contact.
  const parContact = new Map<string, Rapprochement>();
  for (const email of adresses)
    for (const c of clients)
      for (const k of c.contacts ?? [])
        if (k.email && k.email.trim().toLowerCase() === email && !parContact.has(c.id))
          parContact.set(c.id, { tiersId: c.id, raisonSociale: c.raisonSociale, contactId: k.id, contactNom: k.nom, motif: "contact", email });
  if (parContact.size === 1) return [...parContact.values()][0];
  if (parContact.size > 1) return null;

  // 2. Domaine d'entreprise.
  const domaines = new Map<string, string>(); // domaine -> adresse du participant
  for (const email of adresses) {
    const d = domaineEmail(email);
    if (d && !DOMAINES_PUBLICS.has(d) && !internes.has(d) && !domaines.has(d)) domaines.set(d, email);
  }
  if (!domaines.size) return null;
  const candidats = new Map<string, Rapprochement>();
  for (const c of clients) {
    const siens = [c.emailFacturation, ...(c.contacts ?? []).map((k) => k.email)].map(domaineEmail).filter((d): d is string => !!d);
    const commun = siens.find((d) => domaines.has(d));
    if (commun) candidats.set(c.id, { tiersId: c.id, raisonSociale: c.raisonSociale, contactId: null, contactNom: null, motif: "domaine", email: domaines.get(commun)! });
  }
  return candidats.size === 1 ? [...candidats.values()][0] : null;
}
