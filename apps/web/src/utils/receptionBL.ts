// Réception assistée par l'IA : préparation de la photo envoyée et reprise des lignes lues dans le formulaire.
import type { ConfianceLecture, LigneLueBL, MotifRapprochement } from "../types";
import { lireNombre } from "./prix";
import { normaliserSerie } from "./stock";

/** Côté le plus long d'une photo envoyée : largement assez pour lire un bon de livraison, et léger à envoyer. */
export const COTE_MAX_PHOTO = 2400;
/** Au-delà, une photo est réduite avant l'envoi (l'API refuse les images de plus de 3,7 Mo). */
export const TAILLE_MAX_PHOTO = 3_500_000;
const TYPES_IMAGE_LUS = ["image/jpeg", "image/png", "image/webp"];

export const LIBELLES_MOTIF_BL: Record<MotifRapprochement, string> = {
  codeBarres: "code-barres",
  referenceFabricant: "référence fabricant",
  referenceFournisseur: "référence fournisseur",
  code: "code article",
  designation: "désignation proche",
};

export const LIBELLES_CONFIANCE_BL: Record<ConfianceLecture, string> = { haute: "Confiance haute", moyenne: "Confiance moyenne", faible: "Confiance faible" };

/** Dimensions réduites en gardant les proportions (jamais agrandies). */
export function dimensionsReduites(largeur: number, hauteur: number, max = COTE_MAX_PHOTO): { largeur: number; hauteur: number } {
  const plusGrand = Math.max(largeur, hauteur);
  if (plusGrand <= max || plusGrand <= 0) return { largeur, hauteur };
  const k = max / plusGrand;
  return { largeur: Math.round(largeur * k), hauteur: Math.round(hauteur * k) };
}

/** Une photo est convertie en JPEG avant l'envoi si son format n'est pas lu par l'IA (HEIC…) ou si elle est trop lourde. Un PDF part tel quel. */
export function photoAConvertir(type: string, taille: number): boolean {
  if (type === "application/pdf") return false;
  return !TYPES_IMAGE_LUS.includes(type) || taille > TAILLE_MAX_PHOTO;
}

/** Fichier accepté par le sélecteur : une image ou un PDF (le serveur revérifie d'après le contenu). */
export function fichierAccepte(type: string, nom: string): boolean {
  return type.startsWith("image/") || type === "application/pdf" || /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(nom);
}

const fmtQuantite = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3, useGrouping: false });

/**
 * Quantité et numéros de série d'une ligne du formulaire après ajout d'une ligne lue sur le bon.
 * Article suivi : les numéros s'ajoutent (sans doublon) et font la quantité. Sinon les quantités s'additionnent.
 */
export function fusionnerLigneLue(
  existante: { quantite: string; series: string[] } | null,
  ajout: { quantite: number | null; series: string[] },
  suiviSerie: boolean,
): { quantite: string; series: string[] } {
  if (suiviSerie) {
    const series = [...(existante?.series ?? [])];
    for (const s of ajout.series.map(normaliserSerie)) if (s && !series.includes(s)) series.push(s);
    return { quantite: existante?.quantite ?? "", series };
  }
  const avant = existante ? lireNombre(existante.quantite, 3) : null;
  const base = typeof avant === "number" ? avant : 0;
  if (ajout.quantite == null) return { quantite: existante?.quantite ?? "", series: [] };
  return { quantite: fmtQuantite.format(Math.round((base + ajout.quantite) * 1000) / 1000), series: [] };
}

/** Libellé court d'une ligne lue, pour la liste « À rapprocher ». */
export function libelleLigneLue(l: LigneLueBL): string {
  const refs = [l.referenceFabricant, l.referenceFournisseur].filter(Boolean).join(" / ");
  const texte = [refs, l.designation].filter(Boolean).join(" — ");
  return texte || "Ligne sans référence ni désignation";
}

/** Lien vers l'assistant de création d'article, pré-rempli avec la ligne du bon. */
export function lienAssistantArticle(texte: string): string {
  return `/articles/assistant?texte=${encodeURIComponent(texte.slice(0, 4000))}`;
}

/**
 * Prépare le fichier à envoyer : un PDF ou une photo légère part tel quel ; une photo lourde ou dans un format
 * que l'IA ne lit pas (HEIC d'iPhone, si le navigateur sait la décoder) est réduite et convertie en JPEG.
 * Si le navigateur ne sait pas la décoder, le fichier part tel quel et le serveur explique le refus.
 */
export async function preparerFichierBL(fichier: File): Promise<{ contenu: Blob; nom: string }> {
  if (!photoAConvertir(fichier.type, fichier.size) || typeof createImageBitmap !== "function") return { contenu: fichier, nom: fichier.name };
  try {
    const image = await createImageBitmap(fichier, { imageOrientation: "from-image" });
    const { largeur, hauteur } = dimensionsReduites(image.width, image.height);
    const toile = document.createElement("canvas");
    toile.width = largeur;
    toile.height = hauteur;
    toile.getContext("2d")!.drawImage(image, 0, 0, largeur, hauteur);
    image.close();
    const jpeg = await new Promise<Blob | null>((ok) => toile.toBlob(ok, "image/jpeg", 0.85));
    if (!jpeg) return { contenu: fichier, nom: fichier.name };
    return { contenu: jpeg, nom: `${fichier.name.replace(/\.[^.]+$/, "") || "bon-de-livraison"}.jpg` };
  } catch {
    return { contenu: fichier, nom: fichier.name };
  }
}
