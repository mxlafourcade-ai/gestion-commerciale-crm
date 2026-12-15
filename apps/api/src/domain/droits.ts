// Droits des utilisateurs : chaque action d'écriture demande un droit. Le rôle propose des droits par défaut.

export const DROITS = {
  clients: "Clients et prospects (créer, modifier, importer)",
  catalogue: "Catalogue articles et assistant IA",
  ventes: "Devis, commandes, factures en brouillon et CRM (opportunités, rendez-vous)",
  facturation: "Valider les factures et avoirs, saisir les règlements",
  stock: "Stock, réceptions, inventaires et préparations",
  comptabilite: "Export comptable et paramétrage des comptes",
  administration: "Utilisateurs, sociétés et journal d'audit",
} as const;

export type Droit = keyof typeof DROITS;
export const LISTE_DROITS = Object.keys(DROITS) as Droit[];

export const ROLES = {
  ADMINISTRATEUR: { libelle: "Administrateur", droits: LISTE_DROITS },
  COMMERCIAL: { libelle: "Commercial", droits: ["clients", "catalogue", "ventes"] },
  LOGISTIQUE: { libelle: "Logistique", droits: ["stock"] },
  COMPTABLE: { libelle: "Comptable", droits: ["clients", "facturation", "comptabilite"] },
  LECTURE: { libelle: "Consultation seule", droits: [] },
} as const satisfies Record<string, { libelle: string; droits: readonly Droit[] }>;

export type Role = keyof typeof ROLES;

/**
 * Droit exigé par une requête. Les lectures sont ouvertes à tout utilisateur connecté,
 * sauf l'export comptable et l'administration. null = être connecté suffit.
 */
export function droitRequis(methode: string, url: string): Droit | null {
  const chemin = url.split("?")[0];
  const lecture = methode === "GET" || methode === "HEAD";
  if (chemin.startsWith("/api/utilisateurs") || chemin.startsWith("/api/audit") || chemin.startsWith("/api/admin/")) return "administration";
  if (chemin === "/api/session/societe") return null; // chacun choisit sa société de travail parmi celles autorisées
  if (chemin.startsWith("/api/comptabilite")) return "comptabilite";
  if (lecture) return null;
  if (chemin.startsWith("/api/microsoft/")) return null; // chacun relie son propre compte Microsoft 365
  if (chemin.startsWith("/api/societe")) return "administration";
  if (chemin.startsWith("/api/clients")) return "clients";
  if (/^\/api\/(articles|familles|fournisseurs)/.test(chemin)) return "catalogue";
  if (chemin.startsWith("/api/reglements")) return "facturation";
  if (/^\/api\/pieces\/[^/]+\/(valider|avoir|imputer)$/.test(chemin)) return "facturation";
  if (/^\/api\/pieces\/[^/]+\/preparations$/.test(chemin)) return "stock";
  if (chemin.startsWith("/api/pieces")) return "ventes";
  if (/^\/api\/(opportunites|activites|rdv|crm)/.test(chemin)) return "ventes"; // CRM et rendez-vous assistés
  if (/^\/api\/(stock|depots|series|preparations)/.test(chemin)) return "stock";
  return "administration"; // toute écriture non prévue ici est réservée à l'administrateur
}

/** Règles de mot de passe : 12 caractères au moins, pas que des lettres, sans l'identifiant. */
export function problemeMotDePasse(motDePasse: string, identifiant: string): string | null {
  if (motDePasse.length < 12) return "Le mot de passe doit faire au moins 12 caractères.";
  if (motDePasse.length > 200) return "Le mot de passe est trop long.";
  if (/^\p{L}+$/u.test(motDePasse)) return "Le mot de passe doit contenir au moins un chiffre ou un signe.";
  if (identifiant && motDePasse.toLowerCase().includes(identifiant.toLowerCase())) return "Le mot de passe ne doit pas contenir l'identifiant.";
  return null;
}

/** Verrouillage du compte après 5 échecs de connexion, pendant 15 minutes. */
export const ECHECS_MAX = 5;
export const DUREE_VERROU_MS = 15 * 60_000;
/** Une session expire après 10 heures sans activité (une journée de travail). */
export const DUREE_SESSION_MS = 10 * 3600_000;
