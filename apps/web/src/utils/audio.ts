// Enregistrement audio d'un rendez-vous sur place : choix du format, chronomètre, niveau sonore et messages d'erreur.
// Fonctions pures, testées sans navigateur.

/** Formats essayés dans l'ordre : Opus en WebM (Chrome, Edge, Firefox récents), puis AAC en MP4 (Safari, iPhone), puis Ogg (Firefox ancien). */
export const TYPES_ENREGISTREMENT = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"];

/**
 * Format d'enregistrement accepté par le navigateur, ou null si aucun ne l'est
 * (on laisse alors le navigateur choisir son format par défaut).
 */
export function choisirTypeMime(estPrisEnCharge: ((type: string) => boolean) | undefined): string | null {
  if (!estPrisEnCharge) return null;
  for (const t of TYPES_ENREGISTREMENT) {
    try {
      if (estPrisEnCharge(t)) return t;
    } catch {
      /* navigateur qui lève une erreur au lieu de répondre non */
    }
  }
  return null;
}

/** Extension du fichier déposé, d'après le type réellement produit (« audio/webm;codecs=opus » → « webm »). */
export function extensionAudio(typeMime: string): string {
  const t = typeMime.split(";")[0].trim().toLowerCase();
  if (t === "audio/mp4" || t === "audio/x-m4a" || t === "audio/aac") return "m4a";
  if (t === "audio/ogg") return "ogg";
  if (t === "audio/mpeg") return "mp3";
  if (t === "audio/wav" || t === "audio/x-wav") return "wav";
  return "webm";
}

/** Type envoyé au serveur : sans les paramètres de codec, et WebM si le navigateur n'en donne pas. */
export function typeMimeDepot(typeMime: string | null | undefined): string {
  const t = (typeMime ?? "").split(";")[0].trim().toLowerCase();
  return t.startsWith("audio/") ? t : "audio/webm";
}

/** Débit visé : 32 kbit/s suffisent pour la voix, soit environ 14 Mo par heure. */
export const DEBIT_AUDIO = 32_000;

// ---------- Chronomètre (pauses déduites) ----------

export interface Chrono {
  /** Début de la séquence en cours (ms), null en pause ou à l'arrêt. */
  depuis: number | null;
  /** Durée cumulée des séquences terminées (ms). */
  cumul: number;
}

export const chronoArrete = (): Chrono => ({ depuis: null, cumul: 0 });
export const demarrerChrono = (maintenant: number): Chrono => ({ depuis: maintenant, cumul: 0 });
export const pauseChrono = (c: Chrono, maintenant: number): Chrono => (c.depuis == null ? c : { depuis: null, cumul: c.cumul + Math.max(0, maintenant - c.depuis) });
export const reprendreChrono = (c: Chrono, maintenant: number): Chrono => (c.depuis != null ? c : { ...c, depuis: maintenant });
export const dureeChrono = (c: Chrono, maintenant: number): number => c.cumul + (c.depuis == null ? 0 : Math.max(0, maintenant - c.depuis));

/** « 04:07 », ou « 1:02:05 » au-delà d'une heure. */
export function formatChrono(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const deux = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${deux(m)}:${deux(s)}` : `${deux(m)}:${deux(s)}`;
}

/** « 12,4 Mo », « 850 ko ». */
export function formatTaille(octets: number): string {
  if (octets >= 1024 * 1024) return `${(octets / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
  return `${Math.max(1, Math.round(octets / 1024)).toLocaleString("fr-FR")} ko`;
}

// ---------- Niveau sonore ----------

/**
 * Niveau sonore entre 0 et 1, d'après les échantillons temporels d'un AnalyserNode (0 à 255, silence = 128).
 * La racine de la moyenne quadratique est amplifiée pour que la voix normale remplisse la jauge.
 */
export function niveauSonore(echantillons: ArrayLike<number>): number {
  if (!echantillons.length) return 0;
  let somme = 0;
  for (let i = 0; i < echantillons.length; i++) {
    const v = (echantillons[i] - 128) / 128;
    somme += v * v;
  }
  const rms = Math.sqrt(somme / echantillons.length);
  return Math.min(1, rms * 4);
}

// ---------- Compatibilité et erreurs ----------

/** Le navigateur sait-il enregistrer ? (API micro, enregistreur, page sécurisée.) */
export function problemeCompatibilite(env: { getUserMedia: boolean; mediaRecorder: boolean; contexteSecurise: boolean }): string | null {
  if (!env.contexteSecurise) return "L'enregistrement n'est possible que sur une adresse sécurisée (https).";
  if (!env.getUserMedia || !env.mediaRecorder)
    return "Ce navigateur ne sait pas enregistrer le son. Utilisez une version récente de Chrome, Edge, Firefox ou Safari (iPhone : iOS 14.3 ou plus récent).";
  return null;
}

/** Message clair pour un refus ou une panne du micro (erreur de getUserMedia). */
export function messageErreurMicro(e: unknown): string {
  const nom = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "";
  switch (nom) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "L'accès au micro est refusé. Autorisez le micro pour ce site (icône du cadenas ou de la caméra dans la barre d'adresse, ou Réglages > Safari > Micro sur iPhone), puis réessayez.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Aucun micro n'a été trouvé. Branchez un micro ou un casque, puis réessayez.";
    case "NotReadableError":
    case "TrackStartError":
      return "Le micro est déjà utilisé par une autre application (Teams, Zoom…). Fermez-la, puis réessayez.";
    case "OverconstrainedError":
      return "Le micro ne convient pas. Essayez avec un autre micro.";
    default:
      return "Impossible de démarrer l'enregistrement. Rechargez la page et réessayez.";
  }
}

/** Message pour la transcription selon la réponse de l'API (statut 0 = réseau injoignable). */
export function messageErreurTranscription(statut: number, message: string): { titre: string; detail: string } {
  if (statut === 503)
    return {
      titre: "La transcription n'est pas configurée sur le serveur.",
      detail: "Un administrateur doit ajouter la clé MISTRAL_API_KEY dans le fichier .env du serveur, puis redémarrer l'API. L'enregistrement reste déposé en attendant (72 h au plus).",
    };
  if (statut === 502)
    return { titre: "Le service de transcription n'a pas répondu correctement.", detail: `${message} L'enregistrement est conservé : réessayez dans un moment.` };
  if (statut === 409) return { titre: "Aucun enregistrement à transcrire.", detail: "Il a peut-être été supprimé (après une analyse, ou au bout de 72 h). Enregistrez à nouveau ou saisissez vos notes." };
  if (statut === 0) return { titre: "Serveur injoignable.", detail: "Vérifiez votre connexion, puis relancez la transcription." };
  return { titre: "La transcription a échoué.", detail: message };
}
