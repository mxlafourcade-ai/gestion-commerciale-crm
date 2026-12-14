// Pièces de vente (devis, commandes, factures, avoirs) côté navigateur.
// Les calculs reprennent exactement apps/api/src/domain/pieces.ts : montants en BigInt, arrondi au centime
// « demi s'éloignant de zéro », TVA calculée par taux sur la somme des bases.
import type { Article, LignePieceSaisie, StatutPiece, TypePiece } from "../types";
import { lireNombre, versUnites } from "./prix";

// --- Calcul des totaux (copie fidèle du calcul de l'API) ---

export interface LigneACalculer {
  type: "ARTICLE" | "TEXTE";
  quantite: number | string;
  prixUnitaireHT: number | string;
  remisePct?: number | string | null;
  tauxTva: number | string;
  ecoParticipationHT?: number | string | null;
}

// Échelles : prix en 1e-4 €, quantité en 1e-3, remise en 1e-2 %.
const centimes = (v: bigint, echelle: bigint) => {
  const signe = v < 0n ? -1n : 1n;
  const a = v * signe;
  const diviseur = echelle / 100n;
  return signe * ((a + diviseur / 2n) / diviseur);
};

function quantiteMilliemes(q: number | string): bigint {
  return BigInt(Math.round(versUnites(q) / 10)); // versUnites renvoie des dix-millièmes
}

/** Montant HT d'une ligne en centimes : quantité × prix × (1 − remise), plus l'éco-participation. */
export function montantLigneCentimes(l: LigneACalculer): { produit: bigint; eco: bigint } {
  if (l.type === "TEXTE") return { produit: 0n, eco: 0n };
  const q = quantiteMilliemes(l.quantite);
  const pu = BigInt(versUnites(l.prixUnitaireHT));
  const remise = BigInt(Math.round(versUnites(l.remisePct ?? 0) / 100));
  if (remise < 0n || remise > 10000n) throw new Error("Remise entre 0 et 100 %.");
  const produit = centimes(q * pu * (10000n - remise), 100_000_000_000n);
  const eco = centimes(q * BigInt(versUnites(l.ecoParticipationHT ?? 0)), 10_000_000n);
  return { produit, eco };
}

export interface Totaux {
  lignes: number[]; // montant HT de chaque ligne (éco-participation comprise), en euros
  totalHT: number;
  totalEco: number;
  ventilationTva: { taux: number; baseHT: number; montantTva: number }[];
  totalTVA: number;
  totalTTC: number;
}

export function calculerTotaux(lignes: LigneACalculer[]): Totaux {
  const bases = new Map<string, bigint>();
  let totalHT = 0n;
  let totalEco = 0n;
  const montants: number[] = [];
  for (const l of lignes) {
    const { produit, eco } = montantLigneCentimes(l);
    const ht = produit + eco;
    montants.push(Number(ht) / 100);
    if (l.type === "TEXTE") continue;
    totalHT += ht;
    totalEco += eco;
    const taux = String(Number(l.tauxTva));
    bases.set(taux, (bases.get(taux) ?? 0n) + ht);
  }
  let totalTVA = 0n;
  const ventilationTva = [...bases.entries()]
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([taux, base]) => {
      const tauxCentiemes = BigInt(Math.round(Number(taux) * 100));
      const tva = centimes(base * tauxCentiemes, 1_000_000n);
      totalTVA += tva;
      return { taux: Number(taux), baseHT: Number(base) / 100, montantTva: Number(tva) / 100 };
    });
  return {
    lignes: montants,
    totalHT: Number(totalHT) / 100,
    totalEco: Number(totalEco) / 100,
    ventilationTva,
    totalTVA: Number(totalTVA) / 100,
    totalTTC: Number(totalHT + totalTVA) / 100,
  };
}

export interface Marge {
  montant: number;
  tauxMarque: number | null;
  lignesSansPrixAchat: number;
}

/** Marge sur les lignes qui ont un prix d'achat (éco-participation exclue), comme l'API. */
export function calculerMarge(
  lignes: { type: "ARTICLE" | "TEXTE"; quantite: number; ecoParticipationHT: number; prixAchatHT: number | null }[],
  montants: number[],
): Marge {
  let coutAchat = 0;
  let baseMarge = 0;
  lignes.forEach((l, i) => {
    if (l.type !== "ARTICLE" || l.prixAchatHT == null) return;
    coutAchat += l.prixAchatHT * l.quantite;
    baseMarge += (montants[i] ?? 0) - l.ecoParticipationHT * l.quantite;
  });
  const montant = Math.round((baseMarge - coutAchat) * 100) / 100;
  return {
    montant,
    tauxMarque: baseMarge ? Math.round((montant / baseMarge) * 10000) / 100 : null,
    lignesSansPrixAchat: lignes.filter((l) => l.type === "ARTICLE" && l.prixAchatHT == null).length,
  };
}

// --- Statuts et actions ---

export const LIBELLES_STATUT: Record<StatutPiece, string> = {
  BROUILLON: "Brouillon",
  ENVOYE: "Envoyé",
  ACCEPTE: "Accepté",
  REFUSE: "Refusé",
  EN_COURS: "En cours",
  PREPAREE: "Préparée",
  LIVREE: "Livrée",
  ANNULEE: "Annulée",
  VALIDEE: "Validée",
};

export const STATUTS_PAR_TYPE: Record<TypePiece, StatutPiece[]> = {
  DEVIS: ["BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE", "ANNULEE"],
  COMMANDE: ["EN_COURS", "PREPAREE", "LIVREE", "ANNULEE"],
  FACTURE: ["BROUILLON", "VALIDEE", "ANNULEE"],
  AVOIR: ["BROUILLON", "VALIDEE", "ANNULEE"],
};

/** Même règle que l'API : modifiable tant que la pièce n'est ni acceptée, ni préparée, ni annulée. */
export function pieceModifiable(statut: StatutPiece): boolean {
  return statut === "BROUILLON" || statut === "ENVOYE" || statut === "REFUSE" || statut === "EN_COURS";
}

/** Date du jour (ou d'un instant) au format AAAA-MM-JJ, en heure locale. */
export function dateLocale(d: Date | string): string {
  const x = typeof d === "string" ? new Date(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

/** Un devis non accepté dont la date de validité est passée (la veille ou avant) est expiré. */
export function devisExpire(p: { type: TypePiece; statut: StatutPiece; dateValidite: string | null }, maintenant = new Date()): boolean {
  if (p.type !== "DEVIS" || !p.dateValidite) return false;
  if (p.statut !== "BROUILLON" && p.statut !== "ENVOYE") return false;
  return dateLocale(p.dateValidite) < dateLocale(maintenant);
}

export type ActionPiece =
  | { code: "statut"; statut: StatutPiece; libelle: string; confirmation?: string }
  | { code: "transformer"; libelle: string }
  | { code: "valider"; libelle: string };

/** Une commande se facture une fois en cours, préparée ou livrée, et si elle n'a pas déjà une facture (non abandonnée). */
export function commandeFacturable(statut: StatutPiece, suites: { type: TypePiece; statut: StatutPiece }[]): boolean {
  return ["EN_COURS", "PREPAREE", "LIVREE"].includes(statut) && !suites.some((s) => s.type === "FACTURE" && s.statut !== "ANNULEE");
}

/** Actions proposées selon le type et le statut (reflet des transitions autorisées par l'API). */
export function actionsDisponibles(type: TypePiece, statut: StatutPiece): ActionPiece[] {
  const a: ActionPiece[] = [];
  if (type === "FACTURE" || type === "AVOIR") {
    // Un brouillon se valide (numéro définitif, inaltérable) ou s'abandonne ; une pièce validée ne change plus.
    if (statut === "BROUILLON") {
      a.push({ code: "valider", libelle: type === "FACTURE" ? "Valider la facture" : "Valider l'avoir" });
      a.push({ code: "statut", statut: "ANNULEE", libelle: "Abandonner le brouillon", confirmation: `Abandonner ce brouillon ${type === "FACTURE" ? "de facture" : "d'avoir"} ? Il ne pourra plus être validé.` });
    }
    return a;
  }
  if (type === "DEVIS") {
    if (statut === "BROUILLON") a.push({ code: "statut", statut: "ENVOYE", libelle: "Marquer envoyé" });
    if (statut === "ENVOYE" || statut === "REFUSE") a.push({ code: "statut", statut: "BROUILLON", libelle: "Repasser en brouillon" });
    if (statut === "BROUILLON" || statut === "ENVOYE") {
      a.push({ code: "transformer", libelle: "Transformer en commande" });
      a.push({ code: "statut", statut: "REFUSE", libelle: "Refusé" });
      a.push({ code: "statut", statut: "ANNULEE", libelle: "Annuler", confirmation: "Annuler ce devis ? Il ne pourra plus être modifié." });
    }
  } else if (statut === "EN_COURS") {
    a.push({ code: "statut", statut: "ANNULEE", libelle: "Annuler", confirmation: "Annuler cette commande ? Elle ne pourra plus être modifiée." });
  } else if (statut === "PREPAREE") {
    a.push({ code: "statut", statut: "LIVREE", libelle: "Marquer livrée", confirmation: "Marquer cette commande comme livrée au client ?" });
  }
  return a;
}

// --- Saisie des lignes ---

/** Ligne telle qu'elle est saisie : les nombres restent du texte (saisie à la française). */
export interface LigneEdition {
  cle: string;
  type: "ARTICLE" | "TEXTE";
  articleId: string | null;
  code: string;
  designation: string;
  quantite: string;
  unite: string;
  prixUnitaireHT: string;
  remisePct: string;
  tauxTva: number;
  ecoParticipationHT: string;
  prixAchatHT: number | null; // jamais affiché dans les lignes : sert à la marge
}

let compteurCle = 0;
export const nouvelleCle = () => `l${++compteurCle}`;

const fmtSaisie = (max: number, min = 0) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: false });
const fmtQuantite = fmtSaisie(3);
const fmtPrix = fmtSaisie(4, 2);
const fmtRemise = fmtSaisie(2);

export const saisieQuantite = (v: number) => fmtQuantite.format(v);
export const saisiePrix = (v: number | null | undefined) => (v == null ? "" : fmtPrix.format(v));
const saisieFacultative = (v: number | null | undefined, f: Intl.NumberFormat) => (v ? f.format(v) : "");

export function ligneVide(type: "ARTICLE" | "TEXTE", designation = ""): LigneEdition {
  return {
    cle: nouvelleCle(),
    type,
    articleId: null,
    code: "",
    designation,
    quantite: type === "TEXTE" ? "0" : "1",
    unite: type === "TEXTE" ? "" : "U",
    prixUnitaireHT: "",
    remisePct: "",
    tauxTva: 20,
    ecoParticipationHT: "",
    prixAchatHT: null,
  };
}

/** Ligne pré-remplie depuis le catalogue (prix, TVA, éco-participation, prix d'achat pour la marge). */
export function ligneDepuisArticle(a: Article, options: { quantite?: number; avecDescription?: boolean } = {}): LigneEdition {
  const description = options.avecDescription && a.description?.trim() ? `\n${a.description.trim()}` : "";
  return {
    cle: nouvelleCle(),
    type: "ARTICLE",
    articleId: a.id,
    code: a.code,
    designation: `${a.designation}${description}`.slice(0, 2000),
    quantite: saisieQuantite(options.quantite ?? 1),
    unite: a.unite ?? "",
    prixUnitaireHT: saisiePrix(a.prixVenteHT ?? 0),
    remisePct: "",
    tauxTva: Number(a.tauxTva),
    ecoParticipationHT: saisieFacultative(a.ecoParticipationHT, fmtPrix),
    prixAchatHT: a.prixAchatHT,
  };
}

/** Ligne enregistrée (renvoyée par l'API) vers la saisie. */
export function ligneDepuisApi(l: LignePieceSaisie): LigneEdition {
  return {
    cle: nouvelleCle(),
    type: l.type,
    articleId: l.articleId ?? null,
    code: l.code ?? "",
    designation: l.designation,
    quantite: saisieQuantite(l.quantite),
    unite: l.unite ?? "",
    prixUnitaireHT: l.type === "TEXTE" ? "" : saisiePrix(l.prixUnitaireHT),
    remisePct: saisieFacultative(l.remisePct, fmtRemise),
    tauxTva: l.tauxTva,
    ecoParticipationHT: saisieFacultative(l.ecoParticipationHT, fmtPrix),
    prixAchatHT: l.prixAchatHT ?? null,
  };
}

type ChampNombre = "quantite" | "prixUnitaireHT" | "remisePct" | "ecoParticipationHT";
const REGLES: Record<ChampNombre, { libelle: string; decimales: number; max: number }> = {
  quantite: { libelle: "quantité", decimales: 3, max: 1_000_000 },
  prixUnitaireHT: { libelle: "prix unitaire", decimales: 4, max: 100_000_000 },
  remisePct: { libelle: "remise", decimales: 2, max: 100 },
  ecoParticipationHT: { libelle: "éco-participation", decimales: 2, max: 100_000_000 },
};

/** Valeur numérique d'un champ de ligne (vide = 0), ou "invalide". */
export function nombreLigne(l: LigneEdition, champ: ChampNombre): number | "invalide" {
  const r = REGLES[champ];
  const v = lireNombre(l[champ], r.decimales);
  if (v === "invalide") return "invalide";
  if (v != null && v > r.max) return "invalide";
  return v ?? 0;
}

/** Champs en erreur d'une ligne (vide si la ligne est correcte). */
export function champsInvalides(l: LigneEdition): ChampNombre[] {
  if (l.type === "TEXTE") return [];
  return (Object.keys(REGLES) as ChampNombre[]).filter((c) => nombreLigne(l, c) === "invalide");
}

/** Liste des erreurs de saisie, une phrase par problème, prêtes à afficher. */
export function erreursLignes(lignes: LigneEdition[]): string[] {
  const erreurs: string[] = [];
  lignes.forEach((l, i) => {
    if (!l.designation.trim()) erreurs.push(`Ligne ${i + 1} : désignation obligatoire.`);
    for (const c of champsInvalides(l)) erreurs.push(`Ligne ${i + 1} : ${REGLES[c].libelle} invalide.`);
  });
  return erreurs;
}

const ouZero = (v: number | "invalide") => (v === "invalide" ? 0 : v);

/** Ligne prête pour l'API. Les champs invalides comptent pour 0 (la saisie est bloquée avant l'envoi). */
export function ligneVersApi(l: LigneEdition) {
  const texte = l.type === "TEXTE";
  return {
    type: l.type,
    articleId: texte ? null : l.articleId,
    code: texte ? null : l.code.trim() || null,
    designation: l.designation.trim(),
    quantite: texte ? 0 : ouZero(nombreLigne(l, "quantite")),
    unite: texte ? null : l.unite.trim() || null,
    prixUnitaireHT: texte ? 0 : ouZero(nombreLigne(l, "prixUnitaireHT")),
    remisePct: texte ? 0 : ouZero(nombreLigne(l, "remisePct")),
    tauxTva: l.tauxTva,
    ecoParticipationHT: texte ? 0 : ouZero(nombreLigne(l, "ecoParticipationHT")),
    prixAchatHT: texte ? null : l.prixAchatHT,
  };
}

/** Totaux et marge en direct pendant la saisie. */
export function totauxSaisie(lignes: LigneEdition[]): Totaux & { marge: Marge } {
  const api = lignes.map(ligneVersApi);
  const totaux = calculerTotaux(api);
  return { ...totaux, marge: calculerMarge(api, totaux.lignes) };
}

// --- Recherche dans le catalogue ---

/** « 3*p2726he » : quantité 3 et recherche « p2726he ». Sans préfixe, quantité 1. */
export function lireRechercheRapide(saisie: string): { quantite: number; recherche: string } {
  const m = /^\s*(\d+(?:[.,]\d{1,3})?)\s*\*\s*(.*)$/.exec(saisie);
  if (m) {
    const q = Number(m[1]!.replace(",", "."));
    if (q > 0) return { quantite: q, recherche: m[2]!.trim() };
  }
  return { quantite: 1, recherche: saisie.trim() };
}

const normaliser = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Classe les résultats : correspondance exacte (code, référence, code-barres) d'abord, puis début de référence. */
export function classerResultats<T extends Pick<Article, "code" | "referenceFabricant" | "codeBarres" | "designation">>(articles: T[], recherche: string): T[] {
  const r = normaliser(recherche);
  if (!r) return articles;
  const score = (a: T) => {
    const refs = [normaliser(a.code), normaliser(a.referenceFabricant), normaliser(a.codeBarres)];
    if (refs.includes(r)) return 0;
    if (refs.some((x) => x && x.startsWith(r))) return 1;
    if (normaliser(a.designation).startsWith(r)) return 2;
    return 3;
  };
  return articles
    .map((a, i) => ({ a, i, s: score(a) }))
    .sort((x, y) => x.s - y.s || x.i - y.i)
    .map((x) => x.a);
}
