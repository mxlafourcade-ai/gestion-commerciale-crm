// File d'attente des enregistrements non déposés (mode sans réseau).
// L'enregistrement est gardé sur l'appareil, chiffré en AES-GCM avec une clé non extractible,
// puis renvoyé au retour du réseau. La copie locale est effacée dès que le dépôt réussit.
// Le stockage est abstrait (Coffre) : IndexedDB dans le navigateur, mémoire dans les tests.

/** Durée de conservation locale : la même que sur le serveur (72 h), puis l'enregistrement est effacé. */
export const DUREE_MAX_LOCALE_MS = 72 * 3600_000;
const ID_CLE = "cle-audio";

export type Magasin = "cles" | "enregistrements";

/** Stockage clé-valeur qui conserve les objets tels quels (CryptoKey compris). */
export interface Coffre {
  lire<T>(magasin: Magasin, id: string): Promise<T | undefined>;
  ecrire(magasin: Magasin, id: string, valeur: unknown): Promise<void>;
  supprimer(magasin: Magasin, id: string): Promise<void>;
  lister(magasin: Magasin): Promise<string[]>;
}

/** Ce qui est stocké : l'audio chiffré et quelques informations en clair pour l'affichage. */
export interface EnregistrementChiffre {
  sessionId: string;
  iv: Uint8Array<ArrayBuffer>;
  chiffre: ArrayBuffer;
  typeMime: string;
  dureeMs: number;
  octets: number;
  creeLe: number;
}

export type InfosEnAttente = Omit<EnregistrementChiffre, "iv" | "chiffre">;

/** Dépôt sur le serveur. Doit rejeter avec une erreur portant `statut: 0` si le réseau est absent. */
export type FonctionDepot = (sessionId: string, audio: Blob, onProgression?: (fraction: number) => void) => Promise<void>;

export type ResultatEnvoi = { ok: true } | { ok: false; horsLigne: boolean; erreur: unknown } | { ok: false; absent: true };

/** Vrai pour une panne de réseau (pas de réponse du serveur), à distinguer d'un refus de l'API. */
export const estHorsLigne = (e: unknown) => !!e && typeof e === "object" && "statut" in e && (e as { statut: unknown }).statut === 0;

/** Clé AES-GCM 256 bits, générée non extractible au premier usage puis conservée dans le coffre. */
export async function cleDuCoffre(coffre: Coffre, subtle: SubtleCrypto = crypto.subtle): Promise<CryptoKey> {
  const existante = await coffre.lire<CryptoKey>("cles", ID_CLE);
  if (existante) return existante;
  const cle = await subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await coffre.ecrire("cles", ID_CLE, cle);
  return cle;
}

export class FileAttenteAudio extends EventTarget {
  private enCours = new Map<string, Promise<ResultatEnvoi>>();

  constructor(
    private coffre: Coffre,
    private deposer: FonctionDepot,
    private maintenant: () => number = () => Date.now(),
  ) {
    super();
  }

  private signaler() {
    this.dispatchEvent(new Event("changement"));
  }

  /** Garde l'enregistrement chiffré (il remplace un éventuel enregistrement précédent du même rendez-vous). */
  async garder(sessionId: string, audio: Blob, dureeMs: number): Promise<void> {
    const cle = await cleDuCoffre(this.coffre);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const chiffre = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cle, await audio.arrayBuffer());
    const e: EnregistrementChiffre = { sessionId, iv, chiffre, typeMime: audio.type || "audio/webm", dureeMs, octets: audio.size, creeLe: this.maintenant() };
    await this.coffre.ecrire("enregistrements", sessionId, e);
    this.signaler();
  }

  /** Informations sur l'enregistrement en attente d'un rendez-vous (sans l'audio). */
  async infos(sessionId: string): Promise<InfosEnAttente | null> {
    const e = await this.coffre.lire<EnregistrementChiffre>("enregistrements", sessionId);
    if (!e) return null;
    if (this.maintenant() - e.creeLe > DUREE_MAX_LOCALE_MS) {
      await this.supprimer(sessionId);
      return null;
    }
    const { iv: _iv, chiffre: _c, ...infos } = e;
    return infos;
  }

  /** L'audio déchiffré (l'authentification AES-GCM garantit qu'il n'a pas été altéré). */
  async lireAudio(sessionId: string): Promise<Blob | null> {
    const e = await this.coffre.lire<EnregistrementChiffre>("enregistrements", sessionId);
    if (!e) return null;
    const cle = await cleDuCoffre(this.coffre);
    const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv: e.iv }, cle, e.chiffre);
    return new Blob([clair], { type: e.typeMime });
  }

  async supprimer(sessionId: string): Promise<void> {
    await this.coffre.supprimer("enregistrements", sessionId);
    this.signaler();
  }

  /** Rendez-vous ayant un enregistrement en attente (les trop anciens sont effacés au passage). */
  async enAttente(): Promise<InfosEnAttente[]> {
    const liste: InfosEnAttente[] = [];
    for (const id of await this.coffre.lister("enregistrements")) {
      const i = await this.infos(id);
      if (i) liste.push(i);
    }
    return liste;
  }

  /**
   * Dépose l'enregistrement en attente ; la copie locale est effacée si le dépôt réussit.
   * Deux demandes simultanées pour le même rendez-vous (bouton et retour du réseau) ne font qu'un envoi.
   */
  envoyer(sessionId: string, onProgression?: (fraction: number) => void): Promise<ResultatEnvoi> {
    const deja = this.enCours.get(sessionId);
    if (deja) return deja;
    const p = (async (): Promise<ResultatEnvoi> => {
      const audio = (await this.infos(sessionId)) ? await this.lireAudio(sessionId) : null;
      if (!audio) return { ok: false, absent: true };
      try {
        await this.deposer(sessionId, audio, onProgression);
      } catch (erreur) {
        return { ok: false, horsLigne: estHorsLigne(erreur), erreur };
      }
      await this.supprimer(sessionId);
      return { ok: true };
    })().finally(() => this.enCours.delete(sessionId));
    this.enCours.set(sessionId, p);
    return p;
  }

  /** Envoie tout ce qui attend (au retour du réseau ou à l'ouverture de l'application). */
  async envoyerTout(): Promise<{ envoyes: number; restants: number }> {
    let envoyes = 0;
    let restants = 0;
    for (const e of await this.enAttente()) {
      const r = await this.envoyer(e.sessionId);
      if (r.ok) envoyes++;
      else restants++;
    }
    return { envoyes, restants };
  }

  envoiEnCours(sessionId: string): boolean {
    return this.enCours.has(sessionId);
  }
}

/** Coffre en mémoire (tests, ou navigateur sans IndexedDB : rien ne survit alors au rechargement). */
export function coffreMemoire(): Coffre {
  const donnees: Record<Magasin, Map<string, unknown>> = { cles: new Map(), enregistrements: new Map() };
  return {
    lire: async <T,>(m: Magasin, id: string) => donnees[m].get(id) as T | undefined,
    ecrire: async (m, id, v) => void donnees[m].set(id, v),
    supprimer: async (m, id) => void donnees[m].delete(id),
    lister: async (m) => [...donnees[m].keys()],
  };
}
