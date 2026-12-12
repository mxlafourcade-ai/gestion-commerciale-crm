/** Contrôles des identifiants d'entreprise français (repris de apps/api/src/domain/identifiants.ts). */

export function normaliserSiren(valeur: unknown): string | null {
  if (valeur === null || valeur === undefined) return null;
  const chiffres = String(valeur).replace(/\D/g, "");
  return chiffres.length === 0 ? null : chiffres;
}

/** Un SIREN valide compte 9 chiffres et respecte la clé de Luhn. */
export function sirenValide(siren: string): boolean {
  if (!/^\d{9}$/.test(siren)) return false;
  let somme = 0;
  for (let i = 0; i < 9; i++) {
    let n = Number(siren[8 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    somme += n;
  }
  return somme % 10 === 0;
}

/** Numéro de TVA intracommunautaire français calculé depuis le SIREN. */
export function tvaDepuisSiren(siren: string): string {
  const cle = (12 + 3 * (Number(siren) % 97)) % 97;
  return `FR${String(cle).padStart(2, "0")}${siren}`;
}

/**
 * Message d'aide à afficher sous le champ SIREN pendant la saisie,
 * ou null si le champ est vide ou valide.
 */
export function aideSiren(saisie: string): string | null {
  const siren = normaliserSiren(saisie);
  if (!siren) return null;
  if (/[^\d\s]/.test(saisie)) return "Le SIREN ne contient que des chiffres.";
  if (siren.length !== 9) return `Le SIREN compte 9 chiffres (${siren.length} saisi${siren.length > 1 ? "s" : ""}).`;
  if (!sirenValide(siren)) return "Clé de contrôle incorrecte : vérifiez la saisie.";
  return null;
}
