// Coffre IndexedDB : garde la clé de chiffrement (non extractible) et les enregistrements chiffrés sur l'appareil.
import type { Coffre, Magasin } from "./fileAudio";

const BASE = "gestion-commerciale-audio";
const VERSION = 1;

function ouvrir(): Promise<IDBDatabase> {
  return new Promise((resoudre, rejeter) => {
    const r = indexedDB.open(BASE, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const m of ["cles", "enregistrements"] as Magasin[]) if (!db.objectStoreNames.contains(m)) db.createObjectStore(m);
    };
    r.onsuccess = () => resoudre(r.result);
    r.onerror = () => rejeter(r.error ?? new Error("Stockage local indisponible."));
    r.onblocked = () => rejeter(new Error("Stockage local bloqué par un autre onglet."));
  });
}

function requete<T>(db: IDBDatabase, magasin: Magasin, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resoudre, rejeter) => {
    const tx = db.transaction(magasin, mode);
    const r = f(tx.objectStore(magasin));
    tx.oncomplete = () => resoudre(r.result as T);
    tx.onerror = () => rejeter(tx.error ?? r.error);
    tx.onabort = () => rejeter(tx.error ?? new Error("Écriture locale interrompue (espace disque insuffisant ?)."));
  });
}

/** Coffre IndexedDB, ou null si le navigateur n'en dispose pas (navigation privée de certains navigateurs). */
export function coffreIndexedDb(): Coffre | null {
  if (typeof indexedDB === "undefined") return null;
  let db: Promise<IDBDatabase> | null = null;
  const base = () => (db ??= ouvrir().catch((e) => {
    db = null;
    throw e;
  }));
  return {
    lire: async (m, id) => requete(await base(), m, "readonly", (s) => s.get(id)),
    ecrire: async (m, id, v) => void (await requete(await base(), m, "readwrite", (s) => s.put(v, id))),
    supprimer: async (m, id) => void (await requete(await base(), m, "readwrite", (s) => s.delete(id))),
    lister: async (m) => ((await requete<IDBValidKey[]>(await base(), m, "readonly", (s) => s.getAllKeys())) ?? []).map(String),
  };
}
