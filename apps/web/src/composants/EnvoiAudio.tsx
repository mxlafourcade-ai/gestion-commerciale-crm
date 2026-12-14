import { useEffect } from "react";
import { api } from "../api";
import { coffreIndexedDb } from "../utils/coffreIndexedDb";
import { coffreMemoire, FileAttenteAudio } from "../utils/fileAudio";

let instance: FileAttenteAudio | null = null;
let stockageLocal = true;

/** File d'attente unique des enregistrements non déposés (IndexedDB, sinon mémoire de la page). */
export function fileAudio(): FileAttenteAudio {
  if (!instance) {
    const coffre = coffreIndexedDb();
    stockageLocal = !!coffre;
    instance = new FileAttenteAudio(coffre ?? coffreMemoire(), api.deposerAudioRdv);
  }
  return instance;
}

/** Faux si le navigateur n'offre pas de stockage local : un enregistrement non déposé serait perdu en fermant la page. */
export const stockageLocalDisponible = () => (fileAudio(), stockageLocal);

/**
 * Envoie les enregistrements restés sur l'appareil : à l'ouverture de l'application et au retour du réseau,
 * quelle que soit la page affichée.
 */
export function EnvoiAudiosEnAttente() {
  useEffect(() => {
    const envoyer = () => {
      if (navigator.onLine === false) return;
      fileAudio()
        .envoyerTout()
        .catch(() => undefined);
    };
    envoyer();
    window.addEventListener("online", envoyer);
    return () => window.removeEventListener("online", envoyer);
  }, []);
  return null;
}
