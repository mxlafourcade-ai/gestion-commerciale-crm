// Saisie d'une fiche article : conversion formulaire <-> API, contrôles et différences pour la modification.
import type { Article, ArticleSaisi, FicheProposee, TypeArticle } from "../types";
import { lireNombre, versSaisie } from "./prix";

export const LIBELLES_TYPE: Record<TypeArticle, string> = {
  STOCKE: "Matériel stocké",
  SERVICE: "Prestation",
  GARANTIE: "Garantie / support",
  LICENCE: "Licence",
  ABONNEMENT: "Abonnement",
  FORFAIT: "Forfait",
};

export const TAUX_TVA = [20, 10, 5.5, 2.1, 0] as const;

/** Valeurs du formulaire : les nombres restent du texte tant qu'ils sont saisis. */
export interface FormulaireArticle {
  code: string;
  designation: string;
  description: string;
  familleId: string;
  type: TypeArticle;
  marque: string;
  referenceFabricant: string;
  codeBarres: string;
  unite: string;
  prixAchatHT: string;
  prixVenteHT: string;
  tauxTva: string;
  ecoParticipationHT: string;
  suiviSerie: boolean;
  garantieMois: string;
  dureeMois: string;
  actif: boolean;
  notes: string;
}

export const ARTICLE_VIDE: FormulaireArticle = {
  code: "",
  designation: "",
  description: "",
  familleId: "",
  type: "STOCKE",
  marque: "",
  referenceFabricant: "",
  codeBarres: "",
  unite: "U",
  prixAchatHT: "",
  prixVenteHT: "",
  tauxTva: "20",
  ecoParticipationHT: "",
  suiviSerie: false,
  garantieMois: "",
  dureeMois: "",
  actif: true,
  notes: "",
};

const texte = (v: string | null | undefined) => v ?? "";
const entier = (v: number | null | undefined) => (v == null ? "" : String(v));

export function depuisArticle(a: Article): FormulaireArticle {
  return {
    code: a.code,
    designation: a.designation,
    description: texte(a.description),
    familleId: texte(a.familleId),
    type: a.type,
    marque: texte(a.marque),
    referenceFabricant: texte(a.referenceFabricant),
    codeBarres: texte(a.codeBarres),
    unite: a.unite,
    prixAchatHT: versSaisie(a.prixAchatHT),
    prixVenteHT: versSaisie(a.prixVenteHT),
    tauxTva: String(a.tauxTva),
    ecoParticipationHT: a.ecoParticipationHT ? versSaisie(a.ecoParticipationHT) : "",
    suiviSerie: a.suiviSerie,
    garantieMois: entier(a.garantieMois),
    dureeMois: entier(a.dureeMois),
    actif: a.actif,
    notes: texte(a.notes),
  };
}

/** Fiche proposée par l'IA, prête à être complétée (le prix de vente reste vide). */
export function depuisProposition(f: FicheProposee): FormulaireArticle {
  return {
    ...ARTICLE_VIDE,
    designation: f.designation,
    description: texte(f.description),
    familleId: texte(f.familleId),
    type: f.type,
    marque: texte(f.marque),
    referenceFabricant: texte(f.referenceFabricant),
    codeBarres: texte(f.codeBarres),
    unite: f.unite || "U",
    prixAchatHT: versSaisie(f.prixAchatHT),
    prixVenteHT: "",
    tauxTva: String(f.tauxTva),
    ecoParticipationHT: f.ecoParticipationHT ? versSaisie(f.ecoParticipationHT) : "",
    suiviSerie: f.suiviSerie,
    garantieMois: entier(f.garantieMois),
    dureeMois: entier(f.dureeMois),
  };
}

/** Code-barres EAN-8 / EAN-13 / UPC-A valide (clé de contrôle modulo 10), comme côté API. */
export function codeBarresValide(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const chiffres = code.split("").map(Number);
  const cle = chiffres.pop()!;
  const somme = chiffres.reverse().reduce((s, c, i) => s + c * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === cle;
}

export type ErreursArticle = Partial<Record<keyof FormulaireArticle, string>>;

function lireEntier(s: string): number | null | "invalide" {
  const t = s.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t) || Number(t) > 240) return "invalide";
  return Number(t);
}

/** Contrôles de saisie avant envoi ; un objet vide signifie que la fiche peut être envoyée. */
export function controlerArticle(f: FormulaireArticle, creation: boolean): ErreursArticle {
  const e: ErreursArticle = {};
  if (!creation && !f.code.trim()) e.code = "Le code est obligatoire.";
  if (!f.designation.trim()) e.designation = "La désignation est obligatoire.";
  if (!f.unite.trim()) e.unite = "L'unité est obligatoire.";
  const cb = f.codeBarres.trim();
  if (cb && !codeBarresValide(cb)) e.codeBarres = "Code-barres invalide (EAN-8, EAN-13 ou UPC attendu, clé de contrôle incorrecte).";
  if (lireNombre(f.prixAchatHT, 4) === "invalide") e.prixAchatHT = "Montant invalide (4 décimales au plus).";
  if (lireNombre(f.prixVenteHT, 2) === "invalide") e.prixVenteHT = "Montant invalide (2 décimales au plus).";
  if (lireNombre(f.ecoParticipationHT, 2) === "invalide") e.ecoParticipationHT = "Montant invalide (2 décimales au plus).";
  if (lireEntier(f.garantieMois) === "invalide") e.garantieMois = "Nombre de mois entier entre 0 et 240.";
  if (lireEntier(f.dureeMois) === "invalide") e.dureeMois = "Nombre de mois entier entre 0 et 240.";
  return e;
}

const ouNull = (s: string) => (s.trim() === "" ? null : s.trim());
const nombre = (v: number | null | "invalide") => (v === "invalide" ? null : v);

/** Corps envoyé à l'API. À n'appeler qu'après `controlerArticle` sans erreur. */
export function versApi(f: FormulaireArticle): ArticleSaisi {
  const corps: ArticleSaisi = {
    designation: f.designation.trim(),
    description: ouNull(f.description),
    familleId: f.familleId || null,
    type: f.type,
    marque: ouNull(f.marque),
    referenceFabricant: ouNull(f.referenceFabricant),
    codeBarres: ouNull(f.codeBarres),
    unite: f.unite.trim().toUpperCase(),
    prixAchatHT: nombre(lireNombre(f.prixAchatHT, 4)),
    prixVenteHT: nombre(lireNombre(f.prixVenteHT, 2)),
    tauxTva: Number(f.tauxTva),
    ecoParticipationHT: nombre(lireNombre(f.ecoParticipationHT, 2)) ?? 0,
    suiviSerie: f.suiviSerie,
    garantieMois: nombre(lireEntier(f.garantieMois)),
    dureeMois: nombre(lireEntier(f.dureeMois)),
    actif: f.actif,
    notes: ouNull(f.notes),
  };
  // Code vide à la création : l'API attribue le suivant de la famille (ECR-0001…).
  const code = f.code.trim().toUpperCase();
  if (code) corps.code = code;
  return corps;
}

/** Seuls les champs modifiés, pour une modification partielle (PUT) qui n'écrase rien d'autre. */
export function champsModifies(avant: FormulaireArticle, apres: FormulaireArticle): Partial<ArticleSaisi> {
  const a = versApi(avant) as unknown as Record<string, unknown>;
  const b = versApi(apres) as unknown as Record<string, unknown>;
  const diff: Record<string, unknown> = {};
  for (const k of Object.keys(b)) if (a[k] !== b[k]) diff[k] = b[k];
  return diff as Partial<ArticleSaisi>;
}
