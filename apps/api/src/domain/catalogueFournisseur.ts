// Règles de l'import du catalogue d'un fournisseur : adresse du site, contrôle des références lues, tri des lignes.
import { normaliserReference } from "./articles.js";

/** Adresse saisie (« dell.com/fr-fr ») -> page de départ et domaine consultable. null si ce n'est pas un site public. */
export function lireSite(saisie: string | null | undefined): { url: string; domaine: string } | null {
  const texte = saisie?.trim();
  if (!texte || /\s/.test(texte)) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(texte) ? texte : `https://${texte}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.port) return null;
  const hote = u.hostname.toLowerCase();
  // Un vrai nom de domaine : pas d'adresse IP, pas de nom de machine interne.
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])$/.test(hote)) return null;
  if (/\.(local|localhost|internal|lan|home|test)$/.test(hote)) return null;
  return { url: `https://${hote}${u.pathname === "/" ? "" : u.pathname}${u.search}`, domaine: hote.replace(/^www\./, "") };
}

/** L'adresse appartient-elle au domaine du fournisseur (sous-domaines compris) ? */
export function adresseDuDomaine(url: string | null | undefined, domaine: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || u.protocol === "http:") && (u.hostname === domaine || u.hostname.endsWith(`.${domaine}`));
  } catch {
    return false;
  }
}

/**
 * La référence figure-t-elle telle quelle dans les pages consultées ? Comparaison sans casse ni séparateurs,
 * mais sur un mot entier : « P2726H » n'est pas validé par une page qui ne cite que « P2726HE ».
 */
export function referenceVue(reference: string, sources: string): boolean {
  const ref = normaliserReference(reference);
  if (!ref || ref.length < 3) return false;
  const motif = [...ref].map((c) => c.replace(/[^A-Z0-9]/g, "\\$&")).join("[\\s\\-_./]?");
  return new RegExp(`(?<![A-Z0-9])${motif}(?![A-Z0-9])`).test(sources.toUpperCase());
}

export interface ArticleLu {
  designation: string;
  description: string | null;
  marque: string | null;
  referenceFabricant: string;
  referenceFournisseur: string | null;
  familleCode: string | null;
  type: "STOCKE" | "SERVICE" | "GARANTIE" | "LICENCE" | "ABONNEMENT" | "FORFAIT";
  suiviSerie: boolean;
  garantieMois: number | null;
  dureeMois: number | null;
  urlSource: string | null;
}

export interface LigneRetenue extends ArticleLu {
  referenceNormalisee: string;
  fiable: boolean;
}

const court = (s: string | null | undefined, max: number) => s?.trim().slice(0, max) || null;
const mois = (n: number | null) => (n != null && Number.isInteger(n) && n >= 0 && n <= 240 ? n : null);

/** Nettoie ce que l'IA a lu : sans référence ou déjà vue, la ligne est écartée ; le reste est borné et contrôlé. */
export function retenirArticles(
  lus: ArticleLu[],
  options: { domaine: string; sources: string; dejaVues: ReadonlySet<string>; familles: ReadonlySet<string>; familleGamme: string | null },
): LigneRetenue[] {
  const vues = new Set(options.dejaVues);
  const retenues: LigneRetenue[] = [];
  for (const a of lus) {
    const reference = court(a.referenceFabricant, 80);
    const normalisee = normaliserReference(reference);
    const designation = court(a.designation, 200);
    if (!reference || !normalisee || !designation || vues.has(normalisee)) continue;
    vues.add(normalisee);
    const famille = a.familleCode && options.familles.has(a.familleCode) ? a.familleCode : options.familleGamme && options.familles.has(options.familleGamme) ? options.familleGamme : null;
    retenues.push({
      designation,
      description: court(a.description, 4000),
      marque: court(a.marque, 80),
      referenceFabricant: reference,
      referenceNormalisee: normalisee,
      referenceFournisseur: court(a.referenceFournisseur, 80),
      familleCode: famille,
      type: a.type,
      suiviSerie: a.suiviSerie,
      garantieMois: mois(a.garantieMois),
      dureeMois: mois(a.dureeMois),
      urlSource: adresseDuDomaine(a.urlSource, options.domaine) ? a.urlSource!.slice(0, 1000) : null,
      fiable: referenceVue(reference, options.sources),
    });
  }
  return retenues;
}
