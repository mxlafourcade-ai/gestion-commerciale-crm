// Règles et générateur de mots de passe (mêmes règles que l'API).

export const REGLES_MOT_DE_PASSE = [
  "au moins 12 caractères ;",
  "au moins un chiffre ou un signe (pas uniquement des lettres) ;",
  "ne contient pas l'identifiant.",
];

/** Même contrôle que l'API : null si le mot de passe est acceptable, sinon le problème en français. */
export function problemeMotDePasse(motDePasse: string, identifiant: string): string | null {
  if (motDePasse.length < 12) return "Le mot de passe doit faire au moins 12 caractères.";
  if (motDePasse.length > 200) return "Le mot de passe est trop long.";
  if (/^\p{L}+$/u.test(motDePasse)) return "Le mot de passe doit contenir au moins un chiffre ou un signe.";
  const ident = identifiant.trim();
  if (ident && motDePasse.toLowerCase().includes(ident.toLowerCase())) return "Le mot de passe ne doit pas contenir l'identifiant.";
  return null;
}

// Sans caractères ambigus à la dictée ou à la lecture (0/o, 1/l/i).
export const ALPHABET_PROVISOIRE = "abcdefghjkmnpqrstuvwxyz23456789";

type SourceAlea = (tableau: Uint32Array<ArrayBuffer>) => unknown;
const aleaNavigateur: SourceAlea = (t) => crypto.getRandomValues(t);

/** Entier uniforme dans [0, n[ (tirage avec rejet : pas de biais de modulo). */
function tirer(n: number, alea: SourceAlea): number {
  const limite = Math.floor(0x1_0000_0000 / n) * n;
  const t = new Uint32Array(1);
  for (;;) {
    alea(t);
    if (t[0] < limite) return t[0] % n;
  }
}

/**
 * Mot de passe provisoire facile à dicter : trois groupes de 4 caractères, ex. « k7mp-x3dt-9qra ».
 * Environ 59 bits d'aléa ; contient toujours un chiffre et respecte les règles.
 */
export function genererMotDePasse(identifiant = "", alea: SourceAlea = aleaNavigateur): string {
  for (;;) {
    const groupes = [0, 1, 2].map(() => Array.from({ length: 4 }, () => ALPHABET_PROVISOIRE[tirer(ALPHABET_PROVISOIRE.length, alea)]).join(""));
    const mdp = groupes.join("-");
    if (/\d/.test(mdp) && !problemeMotDePasse(mdp, identifiant)) return mdp;
  }
}
