// Factures, avoirs et règlements côté navigateur : états de paiement, répartition d'un règlement,
// choix des lignes d'un avoir. Les montants sont manipulés en centimes (entiers) pour éviter les erreurs d'arrondi.
import type { CategorieOperation, EtatPaiement, LignePiece, ModeReglement, SensReglement, StatutPiece, TypePiece } from "../types";
import { calculerTotaux, dateLocale } from "./pieces";
import { lireNombre } from "./prix";

/** Mentions de pied de facture entre professionnels (copie de apps/api/src/domain/facturation.ts). */
export const MENTIONS_PAIEMENT = [
  "Pas d'escompte pour paiement anticipé.",
  "En cas de retard de paiement : pénalités au taux de 3 fois le taux d'intérêt légal, exigibles dès le lendemain de l'échéance.",
  "Indemnité forfaitaire pour frais de recouvrement en cas de retard : 40 €.",
];

/** Catégorie d'opération imprimée sur la facture (copie de apps/api/src/domain/facturation.ts). */
export const LIBELLES_CATEGORIE: Record<CategorieOperation, string> = {
  BIENS: "Livraison de biens",
  SERVICES: "Prestation de services",
  MIXTE: "Livraison de biens et prestation de services",
};

export const LIBELLES_MODE: Record<ModeReglement, string> = {
  VIREMENT: "Virement",
  CHEQUE: "Chèque",
  CARTE: "Carte bancaire",
  ESPECES: "Espèces",
  PRELEVEMENT: "Prélèvement",
  COMPENSATION: "Imputation d'avoir",
};

/** Modes proposés à la saisie (la compensation est créée par l'imputation d'un avoir). */
export const MODES_SAISIE = ["VIREMENT", "CHEQUE", "CARTE", "ESPECES", "PRELEVEMENT"] as const;

export const LIBELLES_SENS: Record<SensReglement, string> = {
  ENCAISSEMENT: "Encaissement",
  REMBOURSEMENT: "Remboursement",
  COMPENSATION: "Imputation d'avoir",
};

export const versCentimes = (euros: number) => Math.round(euros * 100);
export const depuisCentimes = (centimes: number) => centimes / 100 + 0; // « + 0 » évite un -0

/**
 * Date d'échéance à partir des conditions de paiement (copie de calculerEcheance de l'API) :
 * « à réception » / « comptant » → date de facture ; « 45 jours fin de mois » ; « 30 jours ». Par défaut 30 jours.
 * Sert à annoncer l'échéance d'un brouillon ; l'échéance définitive est fixée par l'API à la validation.
 */
export function calculerEcheance(dateFacture: Date, conditions: string | null | undefined): Date {
  const c = (conditions ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const d = new Date(dateFacture);
  if (/reception|comptant|immediat/.test(c)) return d;
  const m = /(\d{1,3})\s*j/.exec(c);
  const jours = m ? Math.min(Number(m[1]), 60) : 30;
  if (/fin de mois|fdm/.test(c)) {
    const j = Math.min(jours, 45);
    const x = new Date(d.getTime() + j * 86400_000);
    return new Date(x.getFullYear(), x.getMonth() + 1, 0, 12);
  }
  return new Date(d.getTime() + jours * 86400_000);
}

// --- États affichés ---

export type CodeEtat = "BROUILLON" | "ANNULEE" | "A_PAYER" | "PARTIELLE" | "EN_RETARD" | "PAYEE" | "A_REMBOURSER" | "REMBOURSE";

export const LIBELLES_ETAT: Record<CodeEtat, string> = {
  BROUILLON: "Brouillon",
  ANNULEE: "Abandonné",
  A_PAYER: "À payer",
  PARTIELLE: "Partiellement payée",
  EN_RETARD: "En retard",
  PAYEE: "Payée",
  A_REMBOURSER: "À rembourser",
  REMBOURSE: "Remboursé",
};

interface PieceEtat {
  type: TypePiece;
  statut: StatutPiece;
  totalTTC: number;
  solde?: number;
  etatPaiement?: EtatPaiement;
  dateEcheance?: string | null;
}

/** Une facture validée est en retard quand il reste un montant dû et que l'échéance est passée (la veille ou avant). */
export function factureEnRetard(p: PieceEtat, maintenant = new Date()): boolean {
  if (p.type !== "FACTURE" || p.statut !== "VALIDEE" || !p.dateEcheance) return false;
  if ((p.solde ?? 0) <= 0) return false;
  return dateLocale(p.dateEcheance) < dateLocale(maintenant);
}

/** État à afficher en pastille dans les listes et sur la fiche d'une facture ou d'un avoir. */
export function etatFacturation(p: PieceEtat, maintenant = new Date()): CodeEtat {
  if (p.statut === "BROUILLON") return "BROUILLON";
  if (p.statut !== "VALIDEE") return "ANNULEE";
  const solde = p.solde ?? p.totalTTC;
  if (p.type === "AVOIR") return solde > 0 ? "A_REMBOURSER" : "REMBOURSE";
  if (solde <= 0) return "PAYEE";
  if (factureEnRetard(p, maintenant)) return "EN_RETARD";
  return versCentimes(solde) < versCentimes(p.totalTTC) ? "PARTIELLE" : "A_PAYER";
}

/** Nombre de jours de retard (0 si la facture n'est pas en retard). */
export function joursDeRetard(p: PieceEtat, maintenant = new Date()): number {
  if (!factureEnRetard(p, maintenant)) return 0;
  const a = new Date(dateLocale(p.dateEcheance!) + "T12:00:00");
  const b = new Date(dateLocale(maintenant) + "T12:00:00");
  return Math.round((b.getTime() - a.getTime()) / 86400_000);
}

/** Somme des restes dus (en euros), calculée en centimes. */
export function totalRestant(pieces: { solde?: number }[]): number {
  return depuisCentimes(pieces.reduce((s, p) => s + (p.solde && p.solde > 0 ? versCentimes(p.solde) : 0), 0));
}

// --- Répartition d'un règlement sur plusieurs factures ---

export interface PieceARegler {
  id: string;
  numero: string;
  date: string;
  dateEcheance?: string | null;
  solde: number;
}

/** Les plus anciennes d'abord (date de facture, puis numéro) : c'est l'ordre d'imputation habituel. */
export function plusAnciennesDabord<T extends PieceARegler>(pieces: T[]): T[] {
  return [...pieces].sort((a, b) => a.date.localeCompare(b.date) || a.numero.localeCompare(b.numero));
}

/**
 * Répartit un montant reçu (en centimes) sur les pièces, dans l'ordre donné, sans dépasser le reste dû de chacune.
 * Renvoie le montant affecté à chaque pièce (en centimes) et ce qui n'a pas pu être affecté.
 */
export function repartirMontant(montantCentimes: number, pieces: { id: string; solde: number }[]): { affectations: Record<string, number>; nonAffecte: number } {
  let reste = Math.max(0, Math.round(montantCentimes));
  const affectations: Record<string, number> = {};
  for (const p of pieces) {
    const du = Math.max(0, versCentimes(p.solde));
    const part = Math.min(du, reste);
    affectations[p.id] = part;
    reste -= part;
  }
  return { affectations, nonAffecte: reste };
}

export interface ControleRepartition {
  montant: number | null; // centimes, null si saisie vide ou invalide
  affecte: number; // centimes
  reste: number; // montant − affecté, en centimes (négatif si trop affecté)
  erreurs: string[];
}

/**
 * Contrôle la saisie d'un règlement : montant reçu et parts affectées (texte saisi à la française).
 * Le règlement n'est enregistrable que si la liste d'erreurs est vide (même règle que l'API : somme = montant).
 */
export function controlerRepartition(saisieMontant: string, parts: { numero: string; solde: number; saisie: string }[]): ControleRepartition {
  const erreurs: string[] = [];
  const m = lireNombre(saisieMontant, 2);
  const montant = m === null || m === "invalide" ? null : versCentimes(m);
  if (m === "invalide") erreurs.push("Montant reçu invalide (deux décimales au plus).");
  else if (montant === null || montant <= 0) erreurs.push("Indiquez le montant reçu.");
  let affecte = 0;
  for (const p of parts) {
    const v = lireNombre(p.saisie, 2);
    if (v === "invalide") {
      erreurs.push(`${p.numero} : montant invalide.`);
      continue;
    }
    const c = v === null ? 0 : versCentimes(v);
    if (c > versCentimes(p.solde)) erreurs.push(`${p.numero} : ${formatCentimes(c)} affectés pour un reste dû de ${formatCentimes(versCentimes(p.solde))}.`);
    affecte += c;
  }
  const reste = (montant ?? 0) - affecte;
  if (montant !== null && montant > 0) {
    if (affecte === 0) erreurs.push("Affectez le montant à au moins une facture.");
    else if (reste > 0) erreurs.push(`Il reste ${formatCentimes(reste)} à affecter.`);
    else if (reste < 0) erreurs.push(`Vous avez affecté ${formatCentimes(-reste)} de trop.`);
  }
  return { montant, affecte, reste, erreurs };
}

const fmtEuros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
export const formatCentimes = (c: number) => fmtEuros.format(depuisCentimes(c));
/** Montant pour un champ de saisie : 1234.5 → « 1234,50 ». */
export const saisieMontant = (euros: number) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(euros);

/** Montant proposé pour imputer un avoir sur une facture : le plus petit des deux restes. */
export function montantImputation(soldeAvoir: number, soldeFacture: number): number {
  return depuisCentimes(Math.max(0, Math.min(versCentimes(soldeAvoir), versCentimes(soldeFacture))));
}

// --- Avoir : choix des lignes à créditer ---

export interface SelectionLigneAvoir {
  ligneId: string;
  choisie: boolean;
  quantite: string; // saisie à la française
}

/** Lignes d'article de la facture (les lignes de texte ne se créditent pas). */
export const lignesCreditables = (lignes: LignePiece[]) => lignes.filter((l) => l.type === "ARTICLE");

export function selectionInitiale(lignes: LignePiece[]): SelectionLigneAvoir[] {
  return lignesCreditables(lignes).map((l) => ({ ligneId: l.id, choisie: false, quantite: new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3, useGrouping: false }).format(l.quantite) }));
}

/**
 * Demande d'avoir : toutes les lignes (`lignes` absent) ou les lignes cochées avec leur quantité.
 * Renvoie les erreurs de saisie, et le montant TTC estimé de l'avoir.
 */
export function demandeAvoir(
  lignesFacture: LignePiece[],
  selection: SelectionLigneAvoir[],
  tout: boolean,
): { lignes?: { ligneId: string; quantite: number }[]; erreurs: string[]; totalTTC: number } {
  if (tout) return { erreurs: [], totalTTC: calculerTotaux(lignesFacture).totalTTC };
  const parId = new Map(lignesFacture.map((l) => [l.id, l]));
  const erreurs: string[] = [];
  const lignes: { ligneId: string; quantite: number }[] = [];
  const aCalculer: LignePiece[] = [];
  for (const s of selection) {
    if (!s.choisie) continue;
    const l = parId.get(s.ligneId);
    if (!l) continue;
    const q = lireNombre(s.quantite, 3);
    const nom = l.designation.split("\n")[0]!.slice(0, 60);
    if (q === null || q === "invalide" || q <= 0) erreurs.push(`« ${nom} » : quantité invalide.`);
    else if (q > l.quantite) erreurs.push(`« ${nom} » : ${s.quantite} à créditer pour ${l.quantite} facturé(s).`);
    else {
      lignes.push({ ligneId: l.id, quantite: q });
      aCalculer.push({ ...l, quantite: q });
    }
  }
  if (!erreurs.length && !lignes.length) erreurs.push("Cochez au moins une ligne à créditer.");
  return { lignes, erreurs, totalTTC: calculerTotaux(aCalculer).totalTTC };
}

// --- Liens entre pièces ---

const NOMS: Record<TypePiece, string> = { DEVIS: "devis", COMMANDE: "commande", FACTURE: "facture", AVOIR: "avoir" };

/** « Issue du devis », « Issue de la commande », « Avoir sur la facture ». */
export function libelleOrigine(type: TypePiece, origine: TypePiece): string {
  if (type === "AVOIR") return "Avoir sur la facture";
  return origine === "COMMANDE" ? "Issue de la commande" : `Issue du ${NOMS[origine]}`;
}

/** « Transformé en commande », « Facturée », « Avoir ». */
export function libelleSuite(type: TypePiece, suite: TypePiece): string {
  if (suite === "FACTURE") return type === "COMMANDE" ? "Facturée" : "Facture";
  if (suite === "AVOIR") return "Avoir";
  return `Transformé en ${NOMS[suite]}`;
}
