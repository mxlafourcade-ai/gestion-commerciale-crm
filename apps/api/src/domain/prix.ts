// Calculs de prix en entiers (dix-millièmes d'euro) pour éviter les erreurs d'arrondi des nombres flottants.

const ECHELLE = 10_000;

/** Convertit un montant (nombre, texte « 190,40 » ou Decimal Prisma) en dix-millièmes d'euro. */
export function versUnites(v: number | string | { toString(): string }): number {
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
  return centimes / 100;
}

export interface CalculPrix {
  prixVenteTTC: number | null;
  ecoParticipationTTC: number;
  marge: number | null;
  tauxMarque: number | null; // marge / prix de vente, en %
  tauxMarge: number | null; // marge / prix d'achat, en %
  coefficient: number | null; // prix de vente / prix d'achat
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
