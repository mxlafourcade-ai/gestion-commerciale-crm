// Empreinte des mots de passe avec scrypt (module crypto de Node, sans dépendance).
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (mdp: string, sel: Buffer, longueur: number, opts: ScryptOptions) =>
  new Promise<Buffer>((ok, ko) => scryptCb(mdp, sel, longueur, opts, (e, k) => (e ? ko(e) : ok(k))));
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hacherMotDePasse(mdp: string): Promise<string> {
  const sel = randomBytes(16);
  const cle = await scrypt(mdp.normalize("NFC"), sel, 32, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${sel.toString("base64")}$${cle.toString("base64")}`;
}

export async function verifierMotDePasse(mdp: string, stocke: string): Promise<boolean> {
  const [algo, n, r, p, sel, cle] = stocke.split("$");
  if (algo !== "scrypt" || !sel || !cle) return false;
  const attendu = Buffer.from(cle, "base64");
  const calcule = await scrypt(mdp.normalize("NFC"), Buffer.from(sel, "base64"), attendu.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem });
  return timingSafeEqual(attendu, calcule);
}

/** Jeton de session (dans le cookie) et son empreinte (seule stockée en base). */
export function nouveauJeton() {
  const jeton = randomBytes(32).toString("base64url");
  return { jeton, id: empreinteJeton(jeton) };
}
export const empreinteJeton = (jeton: string) => createHash("sha256").update(jeton).digest("hex");
