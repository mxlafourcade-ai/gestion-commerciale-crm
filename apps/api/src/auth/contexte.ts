// Utilisateur et société active de la requête en cours, lisible partout (journal d'audit compris) sans le passer en paramètre.
import { AsyncLocalStorage } from "node:async_hooks";

export interface UtilisateurConnecte {
  id: string;
  identifiant: string;
  nom: string;
  role: string;
  droits: string[];
}

/** Société active : déclarée ici (sans import) pour éviter une dépendance circulaire avec societes.ts. */
export interface SocieteContexte {
  id: string;
  code: string;
  raisonSociale: string;
  idClients: string;
  idCatalogue: string;
  idStock: string;
  societesDuStock: string[];
}

export const contexte = new AsyncLocalStorage<{ utilisateur: UtilisateurConnecte | null; societe?: SocieteContexte | null }>();
export const utilisateurCourant = () => contexte.getStore()?.utilisateur ?? null;
