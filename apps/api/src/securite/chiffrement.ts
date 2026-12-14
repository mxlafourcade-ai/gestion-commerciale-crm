// Chiffrement AES-256-GCM des données sensibles stockées (enregistrements audio, jetons Microsoft).
// Clé : CLE_CHIFFREMENT, 32 octets en base64 (openssl rand -base64 32). À conserver avec les sauvegardes.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export class ChiffrementNonConfigure extends Error {
  constructor() {
    super("Chiffrement non configuré : renseignez CLE_CHIFFREMENT (32 octets en base64, « openssl rand -base64 32 ») dans le fichier .env.");
  }
}

function cle(): Buffer {
  const brute = process.env.CLE_CHIFFREMENT;
  const c = brute ? Buffer.from(brute, "base64") : null;
  if (!c || c.length !== 32) throw new ChiffrementNonConfigure();
  return c;
}

const VERSION = 1;

/** Format : version (1 octet) | IV (12) | étiquette (16) | données chiffrées. */
export function chiffrer(donnees: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cle(), iv);
  const chiffre = Buffer.concat([c.update(donnees), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), chiffre]);
}

export function dechiffrer(paquet: Buffer): Buffer {
  if (paquet.length < 29 || paquet[0] !== VERSION) throw new Error("Données chiffrées illisibles.");
  const d = createDecipheriv("aes-256-gcm", cle(), paquet.subarray(1, 13));
  d.setAuthTag(paquet.subarray(13, 29));
  return Buffer.concat([d.update(paquet.subarray(29)), d.final()]);
}

export const chiffrerTexte = (t: string) => chiffrer(Buffer.from(t, "utf8")).toString("base64");
export const dechiffrerTexte = (t: string) => dechiffrer(Buffer.from(t, "base64")).toString("utf8");
