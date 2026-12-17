// Lecture d'un bon de livraison fournisseur par l'IA : contrôle du fichier et rapprochement avec les référentiels.
// Fonctions pures : le document lu par l'IA est rapproché des fournisseurs, articles et numéros de série connus.
// Rien n'est écrit en stock ici : l'utilisateur relit et valide la réception.
import { codeBarresValide, normaliserReference, ressemblance } from "./articles.js";
import { normaliserSerie } from "./stock.js";

// ---------- Fichier reçu ----------

export type TypeDocumentBL = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

/** Taille maximale du fichier déposé (PDF ou photo). */
export const TAILLE_MAX_BL = 15 * 1024 * 1024;
/** Une image envoyée à l'IA ne doit pas dépasser 5 Mo une fois encodée en base64 (environ 3,75 Mo de fichier). */
export const TAILLE_MAX_IMAGE_BL = Math.floor((5 * 1024 * 1024 * 3) / 4);

/**
 * Type réel du fichier d'après sa signature (ses premiers octets), jamais d'après son nom ni le type annoncé.
 * « heic » : photo HEIC/HEIF d'iPhone, reconnue pour être refusée avec un message clair.
 */
export function detecterTypeFichier(octets: Uint8Array): TypeDocumentBL | "heic" | null {
  const ascii = (debut: number, fin: number) => String.fromCharCode(...octets.subarray(debut, fin));
  if (octets.length >= 5 && ascii(0, 5) === "%PDF-") return "application/pdf";
  if (octets.length >= 3 && octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff) return "image/jpeg";
  if (octets.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((o, i) => octets[i] === o)) return "image/png";
  if (octets.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (octets.length >= 12 && ascii(4, 8) === "ftyp" && ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(ascii(8, 12))) return "heic";
  return null;
}

/** Refus du fichier (code HTTP et message), ou null s'il peut être lu. */
export function problemeFichierBL(type: ReturnType<typeof detecterTypeFichier>, taille: number): { statut: number; message: string } | null {
  if (type === "heic") return { statut: 415, message: "Photo au format HEIC (iPhone) non prise en charge : envoyez-la depuis ce formulaire (elle est convertie automatiquement), ou réglez l'appareil photo sur « Le plus compatible » (JPEG)." };
  if (!type) return { statut: 415, message: "Type de fichier refusé : envoyez une photo (JPEG, PNG, WebP) ou un PDF du bon de livraison." };
  if (taille < 100) return { statut: 400, message: "Fichier vide ou illisible." };
  if (type !== "application/pdf" && taille > TAILLE_MAX_IMAGE_BL) return { statut: 413, message: "Photo trop lourde pour l'analyse (3,7 Mo au plus) : réduisez sa résolution, ou envoyez-la depuis ce formulaire qui la réduit automatiquement." };
  return null;
}

// ---------- Ce que l'IA a lu ----------

export interface FournisseurLu {
  nom: string | null;
  siren: string | null;
  tva: string | null;
}

export interface LigneLue {
  referenceFabricant: string | null;
  referenceFournisseur: string | null;
  designation: string | null;
  quantite: number | null;
  numerosSerie: string[];
  ean: string | null;
}

// ---------- Fournisseur ----------

export interface TiersComparable {
  id: string;
  code: string;
  raisonSociale: string;
  siren: string | null;
  tvaIntracom: string | null;
}

export type Confiance = "haute" | "moyenne" | "faible";

export interface FournisseurPropose {
  id: string;
  code: string;
  raisonSociale: string;
  motif: "siren" | "tva" | "nom";
  confiance: Confiance;
}

const FORMES_JURIDIQUES = new Set(["sa", "sas", "sasu", "sarl", "eurl", "snc", "sca", "sci", "ste", "societe", "group", "groupe", "france", "inc", "ltd", "llc", "gmbh", "bv", "srl"]);

/** Nom d'entreprise comparable : minuscules, sans accents, ponctuation ni forme juridique. « DELL S.A.S. » -> « dell ». */
export function normaliserNomEntreprise(nom: string | null | undefined): string {
  if (!nom) return "";
  const mots = nom
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\./g, "") // S.A.S. -> sas
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const utiles = mots.filter((m) => !FORMES_JURIDIQUES.has(m));
  return (utiles.length ? utiles : mots).join(" ");
}

/** SIREN (9 chiffres) tiré d'un SIREN, d'un SIRET ou d'un numéro de TVA français ; null sinon. */
export function sirenDe(valeur: string | null | undefined): string | null {
  if (!valeur) return null;
  const v = valeur.toUpperCase().replace(/[\s.\-]/g, "");
  const tva = /^FR[0-9A-Z]{2}(\d{9})$/.exec(v);
  if (tva) return tva[1]!;
  if (/^\d{9}$/.test(v)) return v;
  if (/^\d{14}$/.test(v)) return v.slice(0, 9); // SIRET
  return null;
}

const normaliserTva = (v: string | null | undefined) => (v ? v.toUpperCase().replace(/[\s.\-]/g, "") : "");

/** Fournisseur du référentiel qui correspond à celui lu sur le document : SIREN, puis TVA, puis nom. */
export function rapprocherFournisseur(lu: FournisseurLu | null, fournisseurs: TiersComparable[]): { propose: FournisseurPropose | null; candidats: FournisseurPropose[] } {
  if (!lu) return { propose: null, candidats: [] };
  const resume = (t: TiersComparable, motif: FournisseurPropose["motif"], confiance: Confiance): FournisseurPropose => ({ id: t.id, code: t.code, raisonSociale: t.raisonSociale, motif, confiance });
  const siren = sirenDe(lu.siren) ?? sirenDe(lu.tva);
  if (siren) {
    const t = fournisseurs.find((f) => f.siren === siren || sirenDe(f.tvaIntracom) === siren);
    if (t) return { propose: resume(t, "siren", "haute"), candidats: [] };
  }
  const tva = normaliserTva(lu.tva);
  if (tva.length >= 8) {
    const t = fournisseurs.find((f) => normaliserTva(f.tvaIntracom) === tva);
    if (t) return { propose: resume(t, "tva", "haute"), candidats: [] };
  }
  const nom = normaliserNomEntreprise(lu.nom);
  if (!nom) return { propose: null, candidats: [] };
  const egaux = fournisseurs.filter((f) => normaliserNomEntreprise(f.raisonSociale) === nom);
  if (egaux.length === 1) return { propose: resume(egaux[0]!, "nom", "moyenne"), candidats: [] };
  // Nom contenu dans l'autre (« Dell » / « Dell Technologies ») ou désignation proche : candidats seulement.
  const proches = fournisseurs
    .map((f) => {
      const n = normaliserNomEntreprise(f.raisonSociale);
      const inclus = n.length >= 3 && nom.length >= 3 && (` ${n} `.includes(` ${nom} `) || ` ${nom} `.includes(` ${n} `));
      return { f, score: inclus ? 1 : ressemblance(n, nom) };
    })
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  return { propose: null, candidats: (egaux.length > 1 ? egaux.map((f) => ({ f })) : proches).map((x) => resume(x.f, "nom", "faible")) };
}

// ---------- Articles ----------

export interface ArticleRapprochable {
  id: string;
  code: string;
  designation: string;
  referenceNormalisee: string | null;
  codeBarres: string | null;
  suiviSerie: boolean;
  type: string;
  actif: boolean;
}

export interface ReferenceFournisseurConnue {
  articleId: string;
  fournisseurId: string;
  referenceFournisseur: string | null;
}

export type MotifArticle = "codeBarres" | "referenceFabricant" | "referenceFournisseur" | "code" | "designation";

export interface CandidatArticle {
  id: string;
  code: string;
  designation: string;
  suiviSerie: boolean;
  type: string;
  motif: MotifArticle;
  confiance: Confiance;
}

export interface RapprochementArticle {
  articleId: string | null;
  confiance: Confiance | null;
  motif: MotifArticle | null;
  candidats: CandidatArticle[];
}

const RANG: Record<Confiance, number> = { haute: 0, moyenne: 1, faible: 2 };

/**
 * Article du catalogue correspondant à une ligne lue : code-barres, référence fabricant, référence fournisseur,
 * puis code article. Un seul article trouvé au meilleur niveau = proposé ; plusieurs = candidats à départager.
 * À défaut, les désignations proches sont proposées comme candidats (confiance faible).
 */
export function rapprocherLigne(ligne: LigneLue, articles: ArticleRapprochable[], refsFournisseurs: ReferenceFournisseurConnue[], fournisseurId: string | null): RapprochementArticle {
  const trouves = new Map<string, CandidatArticle>();
  const parId = new Map(articles.map((a) => [a.id, a]));
  const noter = (a: ArticleRapprochable | undefined, motif: MotifArticle, confiance: Confiance) => {
    if (!a) return;
    const deja = trouves.get(a.id);
    if (deja && RANG[deja.confiance] <= RANG[confiance]) return;
    trouves.set(a.id, { id: a.id, code: a.code, designation: a.designation, suiviSerie: a.suiviSerie, type: a.type, motif, confiance });
  };

  const ean = ligne.ean?.replace(/\s/g, "") ?? "";
  if (ean && codeBarresValide(ean)) for (const a of articles) if (a.codeBarres === ean) noter(a, "codeBarres", "haute");

  const refFab = normaliserReference(ligne.referenceFabricant);
  const refFour = normaliserReference(ligne.referenceFournisseur);
  // Les documents mélangent souvent les deux colonnes : chaque référence est aussi cherchée dans l'autre rôle (confiance moyenne).
  if (refFab) for (const a of articles) if (a.referenceNormalisee === refFab) noter(a, "referenceFabricant", "haute");
  if (refFour) for (const a of articles) if (a.referenceNormalisee === refFour) noter(a, "referenceFabricant", "moyenne");

  for (const r of refsFournisseurs) {
    const ref = normaliserReference(r.referenceFournisseur);
    if (!ref) continue;
    const memeFournisseur = fournisseurId != null && r.fournisseurId === fournisseurId;
    if (refFour && ref === refFour) noter(parId.get(r.articleId), "referenceFournisseur", memeFournisseur ? "haute" : "moyenne");
    if (refFab && ref === refFab) noter(parId.get(r.articleId), "referenceFournisseur", "moyenne");
  }

  for (const ref of [refFab, refFour]) {
    if (!ref) continue;
    for (const a of articles) if (normaliserReference(a.code) === ref) noter(a, "code", "moyenne");
  }

  if (trouves.size === 0 && ligne.designation) {
    articles
      .map((a) => ({ a, score: ressemblance(ligne.designation!, a.designation) }))
      .filter((x) => x.score >= 0.3)
      .sort((x, y) => y.score - x.score)
      .slice(0, 5)
      .forEach((x) => noter(x.a, "designation", "faible"));
  }

  const candidats = [...trouves.values()].sort((a, b) => RANG[a.confiance] - RANG[b.confiance] || Number(!parId.get(a.id)?.actif) - Number(!parId.get(b.id)?.actif));
  const meilleurs = candidats.filter((c) => c.confiance !== "faible" && c.confiance === candidats[0]?.confiance);
  if (meilleurs.length === 1) {
    const choisi = meilleurs[0]!;
    return { articleId: choisi.id, confiance: choisi.confiance, motif: choisi.motif, candidats: candidats.filter((c) => c.id !== choisi.id) };
  }
  return { articleId: null, confiance: null, motif: null, candidats };
}

// ---------- Quantités et numéros de série ----------

export interface EtatSerieConnue {
  numero: string;
  statut: "EN_STOCK" | "LIVRE" | "HORS_STOCK";
}

/**
 * Quantité et numéros de série à pré-remplir pour une ligne rapprochée, avec les alertes à montrer.
 * Les numéros ne sont gardés que pour un article suivi en série.
 */
export function controlerSeriesLigne(
  ligne: Pick<LigneLue, "quantite" | "numerosSerie">,
  article: { code: string; suiviSerie: boolean; type: string } | null,
  connues: EtatSerieConnue[] = [],
): { quantite: number | null; series: string[]; alertes: string[] } {
  const alertes: string[] = [];
  const lus = ligne.numerosSerie.map(normaliserSerie).filter(Boolean);
  const series = lus.filter((s, i) => lus.indexOf(s) === i);
  const doublons = lus.filter((s, i) => lus.indexOf(s) !== i);
  let quantite = ligne.quantite != null && ligne.quantite > 0 ? ligne.quantite : null;
  if (quantite == null) alertes.push("Quantité livrée illisible ou absente : saisissez-la.");
  if (!article) return { quantite, series, alertes };
  if (article.type !== "STOCKE") alertes.push(`${article.code} n'est pas un article stocké : cette ligne n'entre pas en stock.`);
  if (!article.suiviSerie) {
    if (series.length) alertes.push(`${series.length} numéro(s) de série lu(s), mais ${article.code} n'est pas suivi en série : ignorés.`);
    return { quantite, series: [], alertes };
  }
  if (doublons.length) alertes.push(`Numéro de série lu deux fois : ${[...new Set(doublons)].join(", ")}.`);
  if (quantite != null && !Number.isInteger(quantite)) alertes.push(`${article.code} est suivi en série : la quantité doit être entière.`);
  if (quantite == null && series.length) quantite = series.length;
  if (quantite != null && series.length !== quantite) alertes.push(`${quantite} unité(s) livrée(s) mais ${series.length} numéro(s) de série lu(s) : complétez ou corrigez avant d'enregistrer.`);
  const enStock = connues.filter((c) => c.statut === "EN_STOCK" && series.includes(c.numero)).map((c) => c.numero);
  const dejaSortis = connues.filter((c) => c.statut !== "EN_STOCK" && series.includes(c.numero)).map((c) => c.numero);
  if (enStock.length) alertes.push(`Déjà en stock : ${enStock.join(", ")}. Vérifiez qu'il ne s'agit pas d'une réception déjà saisie.`);
  if (dejaSortis.length) alertes.push(`Déjà connus (livrés ou sortis) : ${dejaSortis.join(", ")}. S'il s'agit d'un retour, passez par « Retour client ».`);
  return { quantite, series, alertes };
}

/** Texte à transmettre à l'assistant de création d'article pour une ligne non rapprochée. */
export function texteLignePourAssistant(l: LigneLue): string {
  return [l.referenceFabricant, l.referenceFournisseur, l.designation, l.ean ? `EAN ${l.ean}` : null].filter(Boolean).join("  ");
}
