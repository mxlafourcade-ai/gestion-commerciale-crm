// Articles d'un fournisseur lus sur son site : choix proposés par défaut et libellés d'avancement.
import type { GammeCatalogue, ImportCatalogue, LigneCatalogue } from "../types";

/** « Dell SAS » -> « FRN-DELL » ; un chiffre est ajouté si le code est déjà pris. */
export function codeFournisseur(raisonSociale: string, pris: string[] = []): string {
  const mots = raisonSociale
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((m) => m && !["SAS", "SASU", "SARL", "SA", "EURL", "FRANCE"].includes(m));
  const base = `FRN-${(mots.join("") || "FOURNISSEUR").slice(0, 16)}`;
  const existants = new Set(pris.map((c) => c.toUpperCase()));
  if (!existants.has(base)) return base;
  let n = 2;
  while (existants.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}

/** Gammes cochées à l'ouverture : tout ce qui n'a pas encore été lu, échecs compris. */
export const gammesParDefaut = (gammes: GammeCatalogue[]): string[] => gammes.filter((g) => g.statut !== "LUE").map((g) => g.id);

/** Articles cochés d'office : à créer, et dont la référence a bien été retrouvée sur le site. */
export const lignesParDefaut = (lignes: LigneCatalogue[]): string[] => lignes.filter((l) => l.statut === "PROPOSEE" && l.fiable).map((l) => l.id);

export const enCours = (i: ImportCatalogue | null): boolean => i?.statut === "RECHERCHE_GAMMES" || i?.statut === "LECTURE";

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** « 3 gammes lues sur 8 · 112 articles trouvés » : gammes demandées seulement. */
export function avancement(gammes: GammeCatalogue[]): string {
  const demandees = gammes.filter((g) => g.statut !== "NON_LUE");
  const finies = demandees.filter((g) => g.statut === "LUE" || g.statut === "ECHEC").length;
  const articles = gammes.reduce((s, g) => s + g.nbLignes, 0);
  return `${pluriel(finies, "gamme")} sur ${demandees.length} · ${pluriel(articles, "article")} trouvé${articles > 1 ? "s" : ""}`;
}

/** « 40 articles créés, 2 déjà au catalogue rattachés au fournisseur. » */
export function bilanCreation(b: { crees: number; rattaches: number }): string {
  const morceaux: string[] = [];
  if (b.crees) morceaux.push(`${pluriel(b.crees, "article")} créé${b.crees > 1 ? "s" : ""}`);
  if (b.rattaches) morceaux.push(`${b.rattaches} déjà au catalogue rattaché${b.rattaches > 1 ? "s" : ""} au fournisseur`);
  return morceaux.length ? `${morceaux.join(", ")}.` : "Rien à créer : ces articles l'étaient déjà.";
}
