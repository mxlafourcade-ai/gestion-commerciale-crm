// Règles métier du catalogue : codes articles, références, doublons.

/** Référence fabricant normalisée : majuscules, sans espaces, tirets, points ni barres. « p2726-he » -> « P2726HE ». */
export function normaliserReference(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const r = ref.toUpperCase().replace(/[\s\-_.\/]/g, "");
  return r.length ? r : null;
}

/** Code-barres EAN-8 / EAN-13 / UPC-A valide (clé de contrôle modulo 10). */
export function codeBarresValide(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const chiffres = code.split("").map(Number);
  const cle = chiffres.pop()!;
  const somme = chiffres.reverse().reduce((s, c, i) => s + c * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === cle;
}

/** Prochain code article de la famille : ECR-0001, ECR-0002… (« ART » sans famille). */
export function prochainCode(prefixe: string | null | undefined, codesExistants: string[]): string {
  const p = (prefixe || "ART").toUpperCase();
  const motif = new RegExp(`^${p.replace(/[^A-Z0-9]/g, "")}-(\\d+)$`);
  const max = codesExistants.reduce((m, c) => {
    const r = motif.exec(c);
    return r ? Math.max(m, Number(r[1])) : m;
  }, 0);
  return `${p}-${String(max + 1).padStart(4, "0")}`;
}

function mots(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((m) => m.length >= 2),
  );
}

/** Ressemblance de deux désignations (indice de Jaccard sur les mots), entre 0 et 1. */
export function ressemblance(a: string, b: string): number {
  const A = mots(a);
  const B = mots(b);
  if (!A.size || !B.size) return 0;
  let commun = 0;
  for (const m of A) if (B.has(m)) commun++;
  return commun / (A.size + B.size - commun);
}

export interface ArticleComparable {
  id: string;
  code: string;
  designation: string;
  referenceNormalisee: string | null;
  codeBarres: string | null;
}

export interface Doublon {
  id: string;
  code: string;
  designation: string;
  motif: "reference" | "codeBarres" | "designation";
}

/** Articles existants qui ressemblent à la fiche proposée : même référence, même code-barres ou désignation très proche. */
export function chercherDoublons(
  fiche: { referenceFabricant?: string | null; codeBarres?: string | null; designation?: string | null },
  existants: ArticleComparable[],
  seuil = 0.6,
): Doublon[] {
  const ref = normaliserReference(fiche.referenceFabricant);
  const resultat: Doublon[] = [];
  for (const a of existants) {
    let motif: Doublon["motif"] | null = null;
    if (ref && a.referenceNormalisee === ref) motif = "reference";
    else if (fiche.codeBarres && a.codeBarres === fiche.codeBarres) motif = "codeBarres";
    else if (fiche.designation && ressemblance(fiche.designation, a.designation) >= seuil) motif = "designation";
    if (motif) resultat.push({ id: a.id, code: a.code, designation: a.designation, motif });
  }
  return resultat;
}
