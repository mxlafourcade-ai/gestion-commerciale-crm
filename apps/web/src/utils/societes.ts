// Multi-société côté écran : partage des référentiels (clients, catalogue, stock) et sociétés autorisées.

export type ChampPartage = "clientsDeId" | "catalogueDeId" | "stockDeId";

/** Les trois référentiels partageables, dans l'ordre d'affichage. */
export const REFERENTIELS: { champ: ChampPartage; nom: string; propres: string; partages: string }[] = [
  { champ: "clientsDeId", nom: "Clients", propres: "propres à cette société", partages: "partagés avec" },
  { champ: "catalogueDeId", nom: "Catalogue", propres: "propre à cette société", partages: "partagé avec" },
  { champ: "stockDeId", nom: "Stock", propres: "propre à cette société", partages: "partagé avec" },
];

interface SocietePartage {
  id: string;
  code: string;
  raisonSociale: string;
  clientsDeId: string | null;
  catalogueDeId: string | null;
  stockDeId: string | null;
}

/**
 * Sociétés qui peuvent prêter ce référentiel : celles qui ont le leur.
 * Une société qui emprunte déjà ce référentiel ne peut pas le prêter (pas de chaîne).
 */
export function sourcesPossibles<T extends SocietePartage>(societes: T[], champ: ChampPartage): T[] {
  return societes.filter((s) => !s[champ]);
}

/** « Clients : propres à cette société » ou « Clients : partagés avec IT — LAFOURCADE IT ». */
export function libellePartage(s: SocietePartage, champ: ChampPartage, societes: SocietePartage[]): string {
  const r = REFERENTIELS.find((x) => x.champ === champ)!;
  const sourceId = s[champ];
  if (!sourceId) return `${r.nom} : ${r.propres}`;
  const source = societes.find((x) => x.id === sourceId);
  return `${r.nom} : ${r.partages} ${source ? `${source.code} — ${source.raisonSociale}` : "une autre société"}`;
}

/** Coche ou décoche une société autorisée, en gardant l'ordre de la liste des sociétés. */
export function basculerSociete(ids: string[], id: string, coche: boolean, ordre: string[]): string[] {
  const s = new Set(ids);
  if (coche) s.add(id);
  else s.delete(id);
  return ordre.filter((x) => s.has(x));
}

/** Vrai si les deux listes contiennent les mêmes sociétés (quel que soit l'ordre). */
export function memesSocietes(a: string[], b: string[]): boolean {
  const sa = new Set(a);
  return sa.size === new Set(b).size && b.every((x) => sa.has(x));
}

/** Code société normalisé comme l'API : majuscules, sans espaces ; null si invalide. */
export function normaliserCodeSociete(code: string): string | null {
  const c = code.trim().toUpperCase();
  return /^[A-Z0-9_-]{1,12}$/.test(c) ? c : null;
}
