// Export comptable : période par défaut, regroupement des écritures par pièce, totaux, contrôles de saisie.

const deux = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;

/** Période par défaut : le mois précédent complet (du 1er au dernier jour), en date locale. */
export function moisPrecedent(aujourdhui: Date = new Date()): { du: string; au: string } {
  const debut = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth() - 1, 1);
  const fin = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), 0); // jour 0 = dernier jour du mois précédent
  return { du: iso(debut), au: iso(fin) };
}

/** « 2026-11-01 » → « 01/11/2026 » (sans passer par Date : pas de décalage de fuseau). */
export function dateFr(isoJour: string | null | undefined): string {
  if (!isoJour) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoJour);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoJour;
}

/** Contrôle de la période saisie avant l'appel à l'API. */
export function problemePeriode(du: string, au: string): string | null {
  const format = /^\d{4}-\d{2}-\d{2}$/;
  if (!format.test(du) || !format.test(au)) return "Indiquez une date de début et une date de fin.";
  if (du > au) return "La date de début doit précéder la date de fin.";
  return null;
}

export interface EcritureAffichee {
  journal: string;
  numero: string;
  date: string;
  compte: string;
  compteTiers: string | null;
  libelle: string;
  debit: number;
  credit: number;
}

export interface GroupePiece<E extends EcritureAffichee> {
  cle: string;
  journal: string;
  numero: string;
  date: string;
  ecritures: E[];
  debit: number; // en euros, arrondis au centime
  credit: number;
  equilibre: boolean;
}

const centimes = (v: number) => Math.round(v * 100);

/** Regroupe les écritures par pièce (journal + n°), dans l'ordre d'arrivée, avec le total de chaque pièce. */
export function grouperParPiece<E extends EcritureAffichee>(ecritures: E[]): GroupePiece<E>[] {
  const groupes = new Map<string, GroupePiece<E>>();
  for (const e of ecritures) {
    const cle = `${e.journal}|${e.numero}`;
    let g = groupes.get(cle);
    if (!g) {
      g = { cle, journal: e.journal, numero: e.numero, date: e.date, ecritures: [], debit: 0, credit: 0, equilibre: true };
      groupes.set(cle, g);
    }
    g.ecritures.push(e);
  }
  for (const g of groupes.values()) {
    const d = g.ecritures.reduce((s, e) => s + centimes(e.debit), 0);
    const c = g.ecritures.reduce((s, e) => s + centimes(e.credit), 0);
    Object.assign(g, { debit: d / 100, credit: c / 100, equilibre: d === c });
  }
  return [...groupes.values()];
}

/** Totaux débit et crédit (calcul en centimes). */
export function totauxEcritures(ecritures: EcritureAffichee[]): { debit: number; credit: number; equilibre: boolean } {
  const d = ecritures.reduce((s, e) => s + centimes(e.debit), 0);
  const c = ecritures.reduce((s, e) => s + centimes(e.credit), 0);
  return { debit: d / 100, credit: c / 100, equilibre: d === c };
}

/** Nom du fichier annoncé par l'en-tête Content-Disposition, sinon le nom proposé. */
export function nomFichierTelecharge(contentDisposition: string | null, parDefaut: string): string {
  if (!contentDisposition) return parDefaut;
  const etoile = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(contentDisposition);
  if (etoile) {
    try {
      return decodeURIComponent(etoile[1].trim().replace(/^"|"$/g, ""));
    } catch {
      /* nom mal encodé : on essaie la forme simple */
    }
  }
  const simple = /filename="?([^";]+)"?/i.exec(contentDisposition);
  return simple ? simple[1].trim() : parDefaut;
}

/** Même règle que l'API pour un compte général : 3 à 13 chiffres ou lettres majuscules. */
export const compteValide = (c: string) => /^[0-9A-Z]{3,13}$/.test(c.trim());
/** Code journal : 1 à 6 chiffres ou lettres majuscules. */
export const journalValide = (j: string) => /^[0-9A-Z]{1,6}$/.test(j.trim());
/** Compte tiers d'un client (vide = code client) : 17 chiffres ou lettres majuscules au plus. */
export const compteTiersValide = (c: string) => c.trim() === "" || /^[0-9A-Z]{1,17}$/.test(c.trim());
