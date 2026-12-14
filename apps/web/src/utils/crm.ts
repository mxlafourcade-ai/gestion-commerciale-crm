// CRM : libellés, formats et préparations utilisés par les écrans opportunités, activités et rendez-vous assistés.
import type {
  Activite,
  ConsentementRdv,
  EtapeOpportunite,
  Opportunite,
  PropositionRdv,
  SourceRdv,
  StatutProposition,
  StatutSessionRdv,
  SyntheseRdv,
  TypeActivite,
} from "../types";

export const ETAPES: EtapeOpportunite[] = ["DECOUVERTE", "PROPOSITION", "NEGOCIATION", "GAGNEE", "PERDUE"];
export const ETAPES_OUVERTES: EtapeOpportunite[] = ["DECOUVERTE", "PROPOSITION", "NEGOCIATION"];

export const LIBELLES_ETAPE: Record<EtapeOpportunite, string> = {
  DECOUVERTE: "Découverte",
  PROPOSITION: "Proposition",
  NEGOCIATION: "Négociation",
  GAGNEE: "Gagnée",
  PERDUE: "Perdue",
};

export const TYPES_ACTIVITE: TypeActivite[] = ["RDV", "APPEL", "EMAIL", "TACHE", "NOTE"];

export const LIBELLES_TYPE_ACTIVITE: Record<TypeActivite, string> = {
  RDV: "Rendez-vous",
  APPEL: "Appel",
  EMAIL: "E-mail",
  TACHE: "Tâche",
  NOTE: "Note",
};

export const LIBELLES_CONSENTEMENT: Record<ConsentementRdv, string> = {
  ACCORD_ORAL: "Accord oral",
  ACCORD_ECRIT: "Accord écrit",
  REFUS: "Refus",
};

export const LIBELLES_SOURCE: Record<SourceRdv, string> = {
  TRANSCRIPTION_TEAMS: "Transcription Teams",
  TRANSCRIPTION_AUTRE: "Transcription",
  NOTES_COMMERCIAL: "Notes du commercial",
};

export const LIBELLES_STATUT_PROPOSITION: Record<StatutProposition, string> = {
  PROPOSEE: "À décider",
  ACCEPTEE: "Acceptée",
  MODIFIEE: "Modifiée (retenue)",
  REJETEE: "Rejetée",
};

export const LIBELLES_STATUT_RDV: Record<StatutSessionRdv, string> = {
  EN_COURS: "Consentement recueilli",
  ANALYSEE: "Analysé, à relire",
  VALIDEE: "Validé",
};

export const libelleEtape = (e: string): string => LIBELLES_ETAPE[e as EtapeOpportunite] ?? e;
export const estOuverte = (e: EtapeOpportunite) => ETAPES_OUVERTES.includes(e);

const nombreFr = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** Délai médian RDV → devis : « moins d'une heure », « 5 h », « 2,5 jours » ; « — » si inconnu. */
export function formatDelai(heures: number | null | undefined): string {
  if (heures == null || !Number.isFinite(heures)) return "—";
  if (heures < 1) return "moins d'une heure";
  if (heures < 48) return `${Math.round(heures)} h`;
  const jours = Math.round((heures / 24) * 10) / 10;
  return `${nombreFr.format(jours)} jours`;
}

/** Pourcentage déjà calculé par l'API (66,7) : « 66,7 % » ; « — » s'il n'y a pas encore de données. */
export function formatPourcentage(v: number | null | undefined): string {
  return v == null ? "—" : `${nombreFr.format(v)} %`;
}

/** Durée en minutes : « 45 min », « 1 h », « 1 h 30 ». */
export function formatDuree(minutes: number | null | undefined): string {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

const deux = (n: number) => String(n).padStart(2, "0");

/** Jour local au format AAAA-MM-JJ (champ <input type="date">). */
export function jourLocal(d: Date): string {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** Date ISO vers la valeur d'un champ <input type="datetime-local"> (heure locale). */
export function versSaisieDateHeure(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${jourLocal(d)}T${deux(d.getHours())}:${deux(d.getMinutes())}`;
}

/** Valeur d'un champ datetime-local vers une date ISO (null si vide ou invalide). */
export function depuisSaisieDateHeure(valeur: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valeur)) return null;
  const d = new Date(valeur);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Jour AAAA-MM-JJ d'une tâche vers une échéance ISO à 9 h (heure locale). */
export function echeanceTache(jour: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(jour);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 9, 0).toISOString();
}

/** Heure pleine suivante (pour pré-remplir un nouveau rendez-vous). */
export function prochaineHeurePleine(maintenant: Date = new Date()): Date {
  const d = new Date(maintenant);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

/** Ajoute des jours, en reportant au lundi une date tombant un samedi ou un dimanche. */
export function ajouterJoursOuvres(depart: Date, jours: number): Date {
  const d = new Date(depart.getFullYear(), depart.getMonth(), depart.getDate() + jours);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return d;
}

/**
 * Échéance lue dans une prochaine étape : « le 15/01 », « 15/01/2027 », « demain », « semaine prochaine ».
 * Sans indication : dans une semaine (jour ouvré). Une date JJ/MM déjà passée cette année désigne l'an prochain.
 */
export function echeanceDepuisTexte(texte: string, aujourdhui: Date = new Date()): string {
  const jour = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), aujourdhui.getDate());
  const t = texte.toLowerCase();
  const m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(t);
  if (m) {
    const j = Number(m[1]);
    const mois = Number(m[2]);
    if (j >= 1 && j <= 31 && mois >= 1 && mois <= 12) {
      let annee = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : jour.getFullYear();
      let d = new Date(annee, mois - 1, j);
      if (!m[3] && d < jour) {
        annee += 1;
        d = new Date(annee, mois - 1, j);
      }
      if (d.getMonth() === mois - 1) return jourLocal(d);
    }
  }
  if (/\bdemain\b/.test(t)) return jourLocal(ajouterJoursOuvres(jour, 1));
  if (/semaine prochaine/.test(t)) return jourLocal(ajouterJoursOuvres(jour, 7));
  if (/\b(aujourd'hui|ce jour|dans la journée)\b/.test(t)) return jourLocal(jour);
  return jourLocal(ajouterJoursOuvres(jour, 7));
}

export interface TacheProposee {
  cle: string;
  objet: string;
  jour: string;
  choisie: boolean;
}

/** Tâches de suivi pré-remplies depuis les « prochaines étapes » de la synthèse (sans doublons ni lignes vides). */
export function tachesDepuisEtapes(etapes: string[], aujourdhui: Date = new Date()): TacheProposee[] {
  const vues = new Set<string>();
  const taches: TacheProposee[] = [];
  for (const brut of etapes) {
    const objet = brut.replace(/\s+/g, " ").trim().slice(0, 200);
    const cle = objet.toLowerCase();
    if (!objet || vues.has(cle)) continue;
    vues.add(cle);
    taches.push({ cle: `etape-${taches.length}`, objet, jour: echeanceDepuisTexte(objet, aujourdhui), choisie: true });
  }
  return taches;
}

/** Tâches cochées, prêtes à envoyer à la validation (objet non vide et date valide). */
export function tachesAEnvoyer(taches: TacheProposee[]): { objet: string; date: string }[] {
  return taches
    .filter((t) => t.choisie && t.objet.trim())
    .map((t) => ({ objet: t.objet.trim().slice(0, 200), date: echeanceTache(t.jour) }))
    .filter((t): t is { objet: string; date: string } => t.date !== null);
}

const texteOuNull = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const listeTextes = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Synthèse reçue de l'API (JSON libre) vers une forme sûre à afficher et à modifier. */
export function normaliserSynthese(brut: unknown): SyntheseRdv {
  const s = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const c = (s.contraintes && typeof s.contraintes === "object" ? s.contraintes : {}) as Record<string, unknown>;
  return {
    contexte: typeof s.contexte === "string" ? s.contexte : "",
    besoins: listeTextes(s.besoins),
    contraintes: { budget: texteOuNull(c.budget), delai: texteOuNull(c.delai), existant: texteOuNull(c.existant) },
    decideurs: listeTextes(s.decideurs),
    objections: listeTextes(s.objections),
    prochainesEtapes: listeTextes(s.prochainesEtapes),
  };
}

/** Liste éditée dans une zone de texte : une ligne par élément. */
export const listeVersTexte = (l: string[]) => l.join("\n");
export const texteVersListe = (t: string) =>
  t
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

/** Synthèse corrigée par le commercial, nettoyée avant l'envoi. */
export function syntheseAEnvoyer(s: SyntheseRdv): SyntheseRdv {
  const propre = (l: string[]) => l.map((x) => x.trim()).filter(Boolean);
  const ouNull = (v: string | null) => (v && v.trim() ? v.trim() : null);
  return {
    contexte: s.contexte.trim(),
    besoins: propre(s.besoins),
    contraintes: { budget: ouNull(s.contraintes.budget), delai: ouNull(s.contraintes.delai), existant: ouNull(s.contraintes.existant) },
    decideurs: propre(s.decideurs),
    objections: propre(s.objections),
    prochainesEtapes: propre(s.prochainesEtapes),
  };
}

/** Rupture : l'article stocké n'a pas assez de disponible pour la quantité proposée. */
export const enRupture = (p: Pick<PropositionRdv, "disponible" | "quantite">) => p.disponible != null && p.disponible < p.quantite;

/** Substitutions encore utiles : sans l'article déjà choisi et avec assez de stock. */
export function substitutionsUtiles(p: Pick<PropositionRdv, "substitutions" | "articleId" | "quantite">) {
  return (p.substitutions ?? []).filter((s) => s.id !== p.articleId && s.disponible >= p.quantite);
}

/** Décompte des lignes proposées : à décider, retenues (avec article), rejetées, acceptées sans article. */
export function resumePropositions(lignes: Pick<PropositionRdv, "statut" | "articleId">[]) {
  const retenue = (l: { statut: StatutProposition }) => l.statut === "ACCEPTEE" || l.statut === "MODIFIEE";
  return {
    total: lignes.length,
    aDecider: lignes.filter((l) => l.statut === "PROPOSEE").length,
    retenues: lignes.filter((l) => retenue(l) && l.articleId).length,
    rejetees: lignes.filter((l) => l.statut === "REJETEE").length,
    sansArticle: lignes.filter((l) => retenue(l) && !l.articleId).length,
  };
}

export type EtapeRdv = "consentement" | "texte" | "relecture" | "validee";

/** Étape du rendez-vous assisté à afficher d'après l'état de la session. */
export function etapeRdv(session: { statut: StatutSessionRdv } | null | undefined): EtapeRdv {
  if (!session) return "consentement";
  if (session.statut === "EN_COURS") return "texte";
  if (session.statut === "ANALYSEE") return "relecture";
  return "validee";
}

/** Source d'après le fichier importé : un .vtt vient de Teams. */
export const sourceDepuisFichier = (nom: string): SourceRdv => (/\.vtt$/i.test(nom) ? "TRANSCRIPTION_TEAMS" : "TRANSCRIPTION_AUTRE");

/** Tâche, relance ou RDV non fait dont la date est passée. */
export const estEnRetard = (a: Pick<Activite, "faite" | "date">, maintenant: Date = new Date()) => !a.faite && new Date(a.date) < maintenant;

/** Opportunités regroupées par étape (vue en colonnes). */
export function grouperParEtape<T extends Pick<Opportunite, "etape" | "montantEstimeHT">>(liste: T[]) {
  return ETAPES.map((etape) => {
    const items = liste.filter((o) => o.etape === etape);
    return { etape, items, montantHT: items.reduce((s, o) => s + (o.montantEstimeHT ?? 0), 0) };
  });
}

/** Champs modifiés entre deux états d'un formulaire (modification partielle : on n'envoie que ce qui change). */
export function champsModifies<T extends Record<string, unknown>>(avant: T, apres: T): Partial<T> {
  const diff: Partial<T> = {};
  for (const k of Object.keys(apres) as (keyof T)[]) {
    if (JSON.stringify(avant[k]) !== JSON.stringify(apres[k])) diff[k] = apres[k];
  }
  return diff;
}

/** État d'une garantie : expirée, échéance sous 90 jours, ou en cours ; null si pas de garantie connue. */
export function etatGarantie(finGarantie: string | null | undefined, maintenant: Date = new Date()): { etat: "expiree" | "bientot" | "ok"; jours: number } | null {
  if (!finGarantie) return null;
  const jours = Math.ceil((new Date(finGarantie).getTime() - maintenant.getTime()) / 86_400_000);
  return { etat: jours < 0 ? "expiree" : jours <= 90 ? "bientot" : "ok", jours };
}

/** Problème bloquant pour enregistrer une opportunité (motif de perte obligatoire). */
export function problemeOpportunite(o: { titre: string; etape: EtapeOpportunite; motifPerte: string | null; tiersId: string }): string | null {
  if (!o.tiersId) return "Choisissez le client.";
  if (!o.titre.trim()) return "Indiquez un titre.";
  if (o.etape === "PERDUE" && !o.motifPerte?.trim()) return "Indiquez le motif de la perte (prix, délai, concurrent…).";
  return null;
}

/** Synthèse en cours de correction : les listes sont éditées comme du texte, une ligne par élément. */
export interface SyntheseEditee {
  contexte: string;
  besoins: string;
  budget: string;
  delai: string;
  existant: string;
  decideurs: string;
  objections: string;
  prochainesEtapes: string;
}

export function syntheseVersEdition(s: SyntheseRdv): SyntheseEditee {
  return {
    contexte: s.contexte,
    besoins: listeVersTexte(s.besoins),
    budget: s.contraintes.budget ?? "",
    delai: s.contraintes.delai ?? "",
    existant: s.contraintes.existant ?? "",
    decideurs: listeVersTexte(s.decideurs),
    objections: listeVersTexte(s.objections),
    prochainesEtapes: listeVersTexte(s.prochainesEtapes),
  };
}

export function editionVersSynthese(e: SyntheseEditee): SyntheseRdv {
  return syntheseAEnvoyer({
    contexte: e.contexte,
    besoins: texteVersListe(e.besoins),
    contraintes: { budget: e.budget, delai: e.delai, existant: e.existant },
    decideurs: texteVersListe(e.decideurs),
    objections: texteVersListe(e.objections),
    prochainesEtapes: texteVersListe(e.prochainesEtapes),
  });
}
