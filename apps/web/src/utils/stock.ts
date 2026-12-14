// Règles côté écran pour le stock et la préparation : numéros de série, quantités, garanties.
import type { MotifMouvement, StatutPreparation, StatutSerie } from "../types";
import { lireNombre } from "./prix";

export const LIBELLES_MOTIF: Record<MotifMouvement, string> = {
  RECEPTION: "Réception",
  PREPARATION: "Préparation",
  RETOUR: "Retour client",
  TRANSFERT: "Transfert",
  INVENTAIRE: "Inventaire",
  CASSE: "Sortie / casse",
};

export const LIBELLES_STATUT_SERIE: Record<StatutSerie, string> = {
  EN_STOCK: "En stock",
  LIVRE: "Livré",
  HORS_STOCK: "Hors stock",
};

export const LIBELLES_STATUT_PREPARATION: Record<StatutPreparation, string> = {
  A_PREPARER: "À préparer",
  VALIDEE: "Validée",
  ANNULEE: "Annulée",
};

const fmtQuantite = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });

/** « 1 234,5 » ; tiret si absent. */
export function quantite(v: number | null | undefined): string {
  return v == null ? "—" : fmtQuantite.format(v);
}

/** Arrondi au millième, comme l'API (évite 0,1 + 0,2 = 0,30000000000000004). */
export function arrondiQuantite(q: number): number {
  return Math.round(q * 1000) / 1000;
}

/** Même normalisation que l'API : sans espaces autour, en majuscules. */
export function normaliserSerie(s: string): string {
  return s.trim().toUpperCase();
}

/**
 * Découpe une saisie (douchette, collage d'une liste depuis Excel ou un e-mail) en numéros de série :
 * séparateurs acceptés : retour à la ligne, tabulation, espace, virgule, point-virgule.
 */
export function decouperSeries(texte: string): string[] {
  return texte
    .split(/[\s,;]+/)
    .map(normaliserSerie)
    .filter(Boolean);
}

export interface OptionsSeries {
  /** Nombre maximal de numéros (quantité demandée sur une préparation). */
  max?: number;
  /** Numéros autorisés (en stock dans le dépôt) ; absent = pas de contrôle. */
  disponibles?: string[];
  /** Pour le message d'erreur, ex. « le dépôt PRINCIPAL ». */
  ou?: string;
}

/**
 * Ajoute à la liste les numéros contenus dans la saisie. Les doublons (déjà saisis ou répétés dans la saisie),
 * les numéros hors stock et ceux qui dépassent la quantité demandée sont refusés, avec un message chacun.
 */
export function ajouterSeries(existantes: string[], saisie: string, options: OptionsSeries = {}): { series: string[]; erreurs: string[]; ajoutees: string[] } {
  const series = [...existantes];
  const erreurs: string[] = [];
  const ajoutees: string[] = [];
  const disponibles = options.disponibles ? new Set(options.disponibles.map(normaliserSerie)) : null;
  for (const n of decouperSeries(saisie)) {
    if (series.includes(n)) {
      erreurs.push(`${n} est déjà saisi.`);
      continue;
    }
    if (disponibles && !disponibles.has(n)) {
      erreurs.push(`${n} n'est pas en stock${options.ou ? ` dans ${options.ou}` : ""}.`);
      continue;
    }
    if (options.max != null && series.length >= options.max) {
      erreurs.push(`${n} refusé : ${quantite(options.max)} numéro${options.max > 1 ? "s" : ""} suffisent pour cette ligne.`);
      continue;
    }
    series.push(n);
    ajoutees.push(n);
  }
  return { series, erreurs, ajoutees };
}

/** Jour local AAAA-MM-JJ, pour comparer des dates sans tenir compte de l'heure. */
function jour(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** La garantie est expirée quand sa date de fin est passée (le dernier jour est encore couvert). */
export function garantieExpiree(finGarantie: string | Date | null | undefined, maintenant = new Date()): boolean {
  if (!finGarantie) return false;
  return jour(new Date(finGarantie)) < jour(maintenant);
}

/** Quantité proposée sur une ligne de préparation : la quantité demandée, limitée au stock du dépôt. */
export function quantiteProposee(demandee: number, enStock: number | undefined): number {
  return arrondiQuantite(Math.max(0, Math.min(demandee, enStock ?? demandee)));
}

/** Quantité saisie (texte à la française, 3 décimales). null si vide, "invalide" sinon. */
export function lireQuantite(saisie: string): number | null | "invalide" {
  return lireNombre(saisie, 3);
}

/** Ligne en cours de saisie sur une préparation ou une opération de stock. */
export interface LigneSaisieStock {
  code: string;
  suiviSerie: boolean;
  quantite: string; // ignorée pour un article suivi : la quantité suit les numéros saisis
  series: string[];
  demandee?: number; // préparation
  enStock?: number; // préparation, sortie
}

/** Quantité effective d'une ligne : nombre de numéros pour un article suivi, saisie sinon. */
export function quantiteLigne(l: LigneSaisieStock): number | "invalide" {
  if (l.suiviSerie) return l.series.length;
  const q = lireQuantite(l.quantite);
  if (q === "invalide") return "invalide";
  return q ?? 0;
}

/** Erreurs bloquantes d'une ligne, en clair. `zeroPermis` : une ligne de préparation peut rester à 0 (préparation partielle). */
export function erreursLigne(l: LigneSaisieStock, zeroPermis = false): string[] {
  const q = quantiteLigne(l);
  if (q === "invalide") return [`${l.code} : quantité invalide.`];
  const e: string[] = [];
  if (q === 0 && !zeroPermis) e.push(l.suiviSerie ? `${l.code} : scannez ou saisissez au moins un numéro de série.` : `${l.code} : indiquez une quantité.`);
  if (l.demandee != null && q > l.demandee) e.push(`${l.code} : ${quantite(q)} préparé(s) pour ${quantite(l.demandee)} demandé(s).`);
  if (l.enStock != null && q > l.enStock) e.push(`${l.code} : stock insuffisant (${quantite(l.enStock)} en stock, ${quantite(q)} demandé(s)).`);
  return e;
}

/** Erreurs d'une préparation : chaque ligne, et au moins une quantité préparée. */
export function erreursPreparation(lignes: LigneSaisieStock[]): string[] {
  const e = lignes.flatMap((l) => erreursLigne(l, true));
  if (!e.length && lignes.every((l) => quantiteLigne(l) === 0)) e.push("Indiquez au moins une quantité préparée.");
  return e;
}

/** La préparation est partielle si une ligne est préparée en dessous de la quantité demandée. */
export function preparationPartielle(lignes: LigneSaisieStock[]): boolean {
  return lignes.some((l) => {
    const q = quantiteLigne(l);
    return l.demandee != null && q !== "invalide" && q < l.demandee;
  });
}

/** Écart d'inventaire : compté − théorique (positif = surplus, négatif = manquant). */
export function ecartInventaire(comptee: number, theorique: number): number {
  return arrondiQuantite(comptee - theorique);
}

/** « +2 », « −1 », « 0 » pour afficher un écart ou un mouvement. */
export function quantiteSignee(v: number): string {
  if (v > 0) return `+${quantite(v)}`;
  if (v < 0) return `−${quantite(-v)}`;
  return "0";
}
