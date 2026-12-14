// Utilisateur de la requête en cours, lisible partout (journal d'audit compris) sans le passer en paramètre.
import { AsyncLocalStorage } from "node:async_hooks";

export interface UtilisateurConnecte {
  id: string;
  identifiant: string;
  nom: string;
  role: string;
  droits: string[];
}

export const contexte = new AsyncLocalStorage<{ utilisateur: UtilisateurConnecte | null }>();
export const utilisateurCourant = () => contexte.getStore()?.utilisateur ?? null;
