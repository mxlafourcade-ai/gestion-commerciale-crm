// Calculs de prix côté navigateur, identiques à apps/api/src/domain/prix.ts :
// entiers en dix-millièmes d'euro pour éviter les erreurs d'arrondi des nombres flottants.

const ECHELLE = 10_000;

/** Convertit un montant (nombre ou texte « 190,40 ») en dix-millièmes d'euro. */
export function versUnites(v: number | string): number {
  const texte = String(v).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(texte)) throw new Error(`Montant invalide : ${v}`);
  const [ent, dec = ""] = texte.replace("-", "").split(".");
  const signe = texte.startsWith("-") ? -1 : 1;
  // Arrondi au dix-millième (demi vers le haut) des décimales en trop.
  const dec5 = (dec + "00000").slice(0, 5);
  const brut = Number(ent) * ECHELLE + Number(dec5.slice(0, 4)) + (Number(dec5[4]) >= 5 ? 1 : 0);
  return signe * brut;
}

/** Arrondi commercial au centime (demi s'éloignant de zéro), résultat en euros. */
export function arrondiCentime(unites: number): number {
  const centimes = Math.sign(unites) * Math.round(Math.abs(unites) / 100);
  return centimes / 100 + 0; // « + 0 » évite un -0 d'affichage
}

export interface CalculPrix {
  prixVenteTTC: number | null;
  ecoParticipationTTC: number;
  marge: number | null;
  tauxMarque: number | null; // marge / prix de vente HT, en %
  tauxMarge: number | null; // marge / prix d'achat HT, en %
  coefficient: number | null; // prix de vente HT / prix d'achat HT
}

/**
 * Prix TTC, marge et coefficient d'un article.
 * L'éco-participation est facturée en plus du prix HT et soumise à la TVA ; elle n'entre pas dans la marge.
 */
export function calculerPrix(a: {
  prixAchatHT?: number | string | null;
  prixVenteHT?: number | string | null;
  tauxTva: number | string;
  ecoParticipationHT?: number | string | null;
}): CalculPrix {
  const tva = versUnites(a.tauxTva); // ex. 20 % -> 200 000
  const avecTva = (u: number) => u + Math.round((u * tva) / (100 * ECHELLE));
  const eco = a.ecoParticipationHT == null ? 0 : versUnites(a.ecoParticipationHT);
  const vente = a.prixVenteHT == null ? null : versUnites(a.prixVenteHT);
  const achat = a.prixAchatHT == null ? null : versUnites(a.prixAchatHT);
  const marge = vente != null && achat != null ? vente - achat : null;
  const pct = (n: number, d: number) => Math.round((n / d) * 10_000) / 100;
  return {
    prixVenteTTC: vente == null ? null : arrondiCentime(avecTva(vente + eco)),
    ecoParticipationTTC: arrondiCentime(avecTva(eco)),
    marge: marge == null ? null : arrondiCentime(marge),
    tauxMarque: marge != null && vente ? pct(marge, vente) : null,
    tauxMarge: marge != null && achat ? pct(marge, achat) : null,
    coefficient: vente != null && achat ? Math.round((vente / achat) * 1000) / 1000 : null,
  };
}

/** Prix de vente HT obtenu en appliquant un coefficient au prix d'achat, arrondi au centime. */
export function prixDepuisCoefficient(prixAchatHT: number | string, coefficient: number | string): number {
  const achat = versUnites(prixAchatHT);
  const coef = versUnites(coefficient);
  return arrondiCentime(Math.round((achat * coef) / ECHELLE));
}

/**
 * Lit un nombre saisi à la française (« 1 234,56 », « 5,5 »).
 * Renvoie null si le champ est vide, "invalide" si la saisie n'est pas un nombre positif ou a trop de décimales.
 */
export function lireNombre(saisie: string, decimalesMax = 2): number | null | "invalide" {
  const texte = saisie.trim().replace(/[\s  ]/g, "").replace(",", ".");
  if (texte === "") return null;
  if (!/^\d+(\.\d+)?$/.test(texte)) return "invalide";
  const dec = texte.split(".")[1] ?? "";
  if (dec.length > decimalesMax) return "invalide";
  return Number(texte);
}

const fmtEuros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const fmtEurosPrecis = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const fmtPct = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtCoef = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** « 249,00 € » ; tiret si absent. `precis` garde jusqu'à 4 décimales (prix d'achat). */
export function euros(v: number | null | undefined, precis = false): string {
  if (v == null) return "—";
  return (precis ? fmtEurosPrecis : fmtEuros).format(v);
}

export function pourcentage(v: number | null | undefined): string {
  return v == null ? "—" : `${fmtPct.format(v)} %`;
}

export function coefficient(v: number | null | undefined): string {
  return v == null ? "—" : fmtCoef.format(v);
}

/** Montant pour un champ de saisie : 190.4 -> « 190,40 », 190.4567 -> « 190,4567 », null -> « ». */
export function versSaisie(v: number | null | undefined): string {
  if (v == null) return "";
  return new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false }).format(v);
}
