// Écritures comptables des ventes et des règlements, et fichiers d'export (FEC, Sage 100).
// Tous les montants sont en centimes (bigint) : aucune erreur d'arrondi, débit = crédit au centime près.
import { calculerTotaux, montantLigneCentimes, type LigneACalculer } from "./pieces.js";

export interface Parametres {
  journalVentes: string;
  libelleJournalVentes: string;
  compteCollectifClients: string;
  comptesVente: Record<string, string>; // type d'article ou LIBRE -> compte
  compteEcoParticipation: string;
  comptesTva: Record<string, string>; // « 20 » -> 445712
  tresorerie: Record<string, { journal: string; libelleJournal: string; compte: string }>;
}

export interface Ecriture {
  journal: string;
  libelleJournal: string;
  numero: string; // n° d'écriture : le n° de la facture, ou REG-… pour un règlement
  date: Date;
  compte: string;
  libelleCompte: string;
  compteTiers: string | null;
  libelleTiers: string | null;
  piece: string; // référence de la pièce justificative
  datePiece: Date;
  libelle: string;
  echeance: Date | null;
  debit: bigint;
  credit: bigint;
}

export interface LigneComptable extends LigneACalculer {
  typeArticle: string | null; // null pour une ligne sans article
  compteFamille: string | null;
}

export interface PieceComptable {
  type: "FACTURE" | "AVOIR";
  numero: string;
  date: Date;
  dateEcheance: Date | null;
  clientNom: string;
  compteTiers: string;
  lignes: LigneComptable[];
}

export interface ReglementComptable {
  id: string;
  sens: "ENCAISSEMENT" | "REMBOURSEMENT" | "COMPENSATION";
  mode: string;
  date: Date;
  montant: number;
  clientNom: string;
  compteTiers: string;
  reference: string | null;
  pieces: string[]; // numéros des factures ou avoirs réglés
}

export class AnomalieComptable extends Error {}

const versCentimes = (n: number) => BigInt(Math.round(n * 100));

/** Libellé usuel d'un compte d'après le plan comptable général. */
export function libelleCompte(compte: string, p: Parametres): string {
  if (compte === p.compteCollectifClients) return "Clients";
  const tva = Object.entries(p.comptesTva).find(([, c]) => c === compte);
  if (tva) return `TVA collectée ${tva[0].replace(".", ",")} %`;
  if (compte.startsWith("707")) return "Ventes de marchandises";
  if (compte.startsWith("706")) return "Prestations de services";
  if (compte.startsWith("708")) return "Produits des activités annexes";
  if (compte.startsWith("5112")) return "Chèques à encaisser";
  if (compte.startsWith("512")) return "Banque";
  if (compte.startsWith("53")) return "Caisse";
  return compte;
}

/** Compte de produits d'une ligne : celui de la famille s'il existe, sinon celui du type d'article. */
export function compteVente(l: Pick<LigneComptable, "typeArticle" | "compteFamille">, p: Parametres): string {
  const c = l.compteFamille || p.comptesVente[l.typeArticle ?? "LIBRE"] || p.comptesVente.LIBRE;
  if (!c) throw new AnomalieComptable(`Aucun compte de vente pour le type « ${l.typeArticle ?? "ligne libre"} ».`);
  return c;
}

/** Libellé d'écriture, limité à 35 caractères (longueur maximale dans Sage 100). */
export function libelleEcriture(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 35);
}

/**
 * Écritures d'une facture (ou d'un avoir, au sens inverse) :
 * débit du client pour le TTC, crédit des comptes de produits pour le HT et de la TVA collectée par taux.
 */
export function ecrituresPiece(f: PieceComptable, p: Parametres): Ecriture[] {
  const totaux = calculerTotaux(f.lignes);
  const produits = new Map<string, bigint>();
  const ajouter = (compte: string, m: bigint) => m !== 0n && produits.set(compte, (produits.get(compte) ?? 0n) + m);
  for (const l of f.lignes) {
    if (l.type === "TEXTE") continue;
    const { produit, eco } = montantLigneCentimes(l);
    ajouter(compteVente(l, p), produit);
    ajouter(p.compteEcoParticipation, eco);
  }
  const tva = totaux.ventilationTva
    .filter((v) => v.montantTva !== 0)
    .map((v) => {
      const compte = p.comptesTva[String(v.taux)];
      if (!compte) throw new AnomalieComptable(`${f.numero} : aucun compte de TVA pour le taux de ${v.taux} %.`);
      return { compte, montant: versCentimes(v.montantTva) };
    });
  const ttc = versCentimes(totaux.totalTTC);
  const avoir = f.type === "AVOIR";
  const commun = {
    journal: p.journalVentes,
    libelleJournal: p.libelleJournalVentes,
    numero: f.numero,
    date: f.date,
    piece: f.numero,
    datePiece: f.date,
    libelle: libelleEcriture(f.numero, f.clientNom),
  };
  // sens « normal » d'une facture ; un avoir inverse débit et crédit
  const ligne = (compte: string, montant: bigint, auDebit: boolean, tiers = false): Ecriture => {
    const debit = auDebit !== avoir;
    return {
      ...commun,
      compte,
      libelleCompte: libelleCompte(compte, p),
      compteTiers: tiers ? f.compteTiers : null,
      libelleTiers: tiers ? f.clientNom : null,
      echeance: tiers ? f.dateEcheance : null,
      debit: debit ? montant : 0n,
      credit: debit ? 0n : montant,
    };
  };
  const ecritures = [
    ligne(p.compteCollectifClients, ttc, true, true),
    ...[...produits.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([c, m]) => ligne(c, m, false)),
    ...tva.map((t) => ligne(t.compte, t.montant, false)),
  ].filter((e) => e.debit !== 0n || e.credit !== 0n);
  verifierEquilibre(ecritures, f.numero);
  return ecritures;
}

/** Écritures d'un règlement : encaissement (banque au débit, client au crédit) ou remboursement (l'inverse). Une compensation n'en produit pas. */
export function ecrituresReglement(r: ReglementComptable, p: Parametres): Ecriture[] {
  if (r.sens === "COMPENSATION") return [];
  const t = p.tresorerie[r.mode];
  if (!t) throw new AnomalieComptable(`Aucun journal de trésorerie pour le mode de règlement « ${r.mode} ».`);
  const montant = versCentimes(r.montant);
  const numero = `REG-${r.id.slice(0, 8).toUpperCase()}`;
  const encaissement = r.sens === "ENCAISSEMENT";
  const commun = {
    journal: t.journal,
    libelleJournal: t.libelleJournal,
    numero,
    date: r.date,
    piece: r.reference?.slice(0, 20) || numero,
    datePiece: r.date,
    libelle: libelleEcriture(encaissement ? "Règlement" : "Remboursement", r.clientNom, r.pieces.join(" ")),
    echeance: null,
  };
  const ecritures: Ecriture[] = [
    { ...commun, compte: t.compte, libelleCompte: libelleCompte(t.compte, p), compteTiers: null, libelleTiers: null, debit: encaissement ? montant : 0n, credit: encaissement ? 0n : montant },
    { ...commun, compte: p.compteCollectifClients, libelleCompte: "Clients", compteTiers: r.compteTiers, libelleTiers: r.clientNom, debit: encaissement ? 0n : montant, credit: encaissement ? montant : 0n },
  ];
  verifierEquilibre(ecritures, numero);
  return ecritures;
}

export function verifierEquilibre(ecritures: Ecriture[], ref: string) {
  const d = ecritures.reduce((s, e) => s + e.debit, 0n);
  const c = ecritures.reduce((s, e) => s + e.credit, 0n);
  if (d !== c) throw new AnomalieComptable(`${ref} : écriture déséquilibrée (débit ${euros(d)}, crédit ${euros(c)}).`);
}

// ---------- Mise en forme des fichiers ----------

/** Date du jour à Paris (pas en UTC : une facture de 23 h 30 reste datée du jour). */
export function jourParis(d: Date): { a: string; m: string; j: string } {
  const [a, m, j] = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d).split("-");
  return { a, m, j };
}
const aaaammjj = (d: Date) => { const x = jourParis(d); return `${x.a}${x.m}${x.j}`; };
const jjmmaaaa = (d: Date) => { const x = jourParis(d); return `${x.j}${x.m}${x.a}`; };

/** Montant en euros avec une virgule décimale, sans séparateur de milliers : 1234,50. */
export function euros(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / 100n},${String(a % 100n).padStart(2, "0")}`;
}

/** Retire les caractères qui casseraient le fichier (séparateurs, retours à la ligne). */
const propre = (s: string | null | undefined, sep: string) => (s ?? "").replace(/[\r\n\t]+/g, " ").split(sep).join(" ").trim();

export const ENTETES_FEC = ["JournalCode", "JournalLib", "EcritureNum", "EcritureDate", "CompteNum", "CompteLib", "CompAuxNum", "CompAuxLib", "PieceRef", "PieceDate", "EcritureLib", "Debit", "Credit", "EcritureLet", "DateLet", "ValidDate", "Montantdevise", "Idevise"];

/** Fichier au format FEC (article A47 A-1 du LPF) : 18 colonnes séparées par des tabulations. Importable dans Sage 100. */
export function fichierFEC(ecritures: Ecriture[], dateValidation: Date): string {
  const lignes = ecritures.map((e) =>
    [e.journal, e.libelleJournal, e.numero, aaaammjj(e.date), e.compte, e.libelleCompte, e.compteTiers ?? "", e.libelleTiers ?? "", e.piece, aaaammjj(e.datePiece), e.libelle, euros(e.debit), euros(e.credit), "", "", aaaammjj(dateValidation), "", ""]
      .map((v) => propre(v, "\t"))
      .join("\t"),
  );
  return [ENTETES_FEC.join("\t"), ...lignes].join("\r\n") + "\r\n";
}

export const ENTETES_SAGE = ["Journal", "Date", "N° pièce", "Référence", "Compte général", "Compte tiers", "Libellé", "Date d'échéance", "Débit", "Crédit"];

/** Fichier pour le format d'import paramétrable de Sage 100 : point-virgule, dates JJMMAAAA, virgule décimale. */
export function fichierSage(ecritures: Ecriture[]): string {
  const lignes = ecritures.map((e) =>
    [e.journal, jjmmaaaa(e.date), e.numero, e.piece, e.compte, e.compteTiers ?? "", e.libelle, e.echeance ? jjmmaaaa(e.echeance) : "", e.debit ? euros(e.debit) : "", e.credit ? euros(e.credit) : ""]
      .map((v) => propre(v, ";"))
      .join(";"),
  );
  return [ENTETES_SAGE.join(";"), ...lignes].join("\r\n") + "\r\n";
}

/** Encodage ISO-8859-1 (Windows), lu sans souci par Sage ; les caractères hors de cette table deviennent « ? ». */
export function encoderWindows(texte: string): Buffer {
  const remplacements: Record<string, string> = { "€": "EUR", "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "œ": "oe", "Œ": "OE" };
  const t = texte.replace(/[€’‘“”–—…œŒ]/g, (c) => remplacements[c]).replace(/[^\x00-\xff]/g, "?");
  return Buffer.from(t, "latin1");
}

export function totalDebit(ecritures: Ecriture[]): bigint {
  return ecritures.reduce((s, e) => s + e.debit, 0n);
}
