// Droits des utilisateurs côté écran : masquer ce que l'utilisateur ne peut pas faire.
// La sécurité reste assurée par l'API (403) ; ici on évite seulement les boutons inutiles.

export type Droit = "clients" | "catalogue" | "ventes" | "facturation" | "stock" | "comptabilite" | "administration";

export const ORDRE_DROITS: Droit[] = ["clients", "catalogue", "ventes", "facturation", "stock", "comptabilite", "administration"];

/** Nom court de chaque droit, pour les listes et les cases à cocher. */
export const NOMS_DROITS: Record<Droit, string> = {
  clients: "Clients",
  catalogue: "Catalogue",
  ventes: "Ventes",
  facturation: "Facturation",
  stock: "Stock",
  comptabilite: "Comptabilité",
  administration: "Administration",
};

/** « Clients, Ventes » ou « consultation seule ». */
export function resumeDroits(droits: string[]): string {
  const noms = ORDRE_DROITS.filter((d) => droits.includes(d)).map((d) => NOMS_DROITS[d]);
  return noms.length ? noms.join(", ") : "consultation seule";
}

/** Droits dont dépend même la consultation (les autres écrans sont lisibles par tout utilisateur connecté). */
export const DROITS_LECTURE_RESTREINTE: Droit[] = ["comptabilite", "administration"];

export interface PorteurDroits {
  droits: string[];
}

export function aDroit(u: PorteurDroits | null | undefined, droit: Droit | null): boolean {
  if (!droit) return !!u;
  return !!u && u.droits.includes(droit);
}

/**
 * Droit nécessaire pour ouvrir une page de l'application (null = tout utilisateur connecté).
 * Les pages de création ou d'opération demandent le droit d'écriture correspondant.
 */
export function droitPourPage(chemin: string): Droit | null {
  const c = chemin.replace(/\/+$/, "") || "/";
  if (c.startsWith("/utilisateurs") || c.startsWith("/parametres/societe")) return "administration";
  if (c.startsWith("/comptabilite")) return "comptabilite";
  if (c === "/clients/nouveau" || c === "/clients/import") return "clients";
  if (c === "/articles/nouveau" || c === "/articles/assistant" || /^\/articles\/fournisseur(\/|$)/.test(c)) return "catalogue";
  if (c === "/devis/nouveau" || c === "/factures/nouvelle") return "ventes";
  if (c === "/crm/opportunites/nouvelle" || c === "/crm/activites/nouvelle") return "ventes";
  if (/^\/stock\/(reception|sortie|retour|transfert|inventaire)$/.test(c)) return "stock";
  return null;
}

/** Les droits proposés par un rôle, dans l'ordre d'affichage. */
export function droitsDuRole(roles: Record<string, { droits: readonly string[] }>, role: string): string[] {
  const r = roles[role];
  return r ? ORDRE_DROITS.filter((d) => r.droits.includes(d)) : [];
}

/** Vrai si les droits cochés correspondent exactement à ceux du rôle (sinon : « personnalisés »). */
export function droitsConformesAuRole(roles: Record<string, { droits: readonly string[] }>, role: string, droits: string[]): boolean {
  const attendus = droitsDuRole(roles, role);
  return attendus.length === new Set(droits).size && attendus.every((d) => droits.includes(d));
}

/** Coche ou décoche un droit en gardant l'ordre d'affichage. */
export function basculerDroit(droits: string[], droit: string, coche: boolean): string[] {
  const s = new Set(droits);
  if (coche) s.add(droit);
  else s.delete(droit);
  return ORDRE_DROITS.filter((d) => s.has(d));
}
