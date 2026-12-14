// Enregistrements audio des rendez-vous : chiffrés sur disque, temporaires, purgés dès que la transcription est acceptée.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { chiffrer, dechiffrer } from "./securite/chiffrement.js";

export const TYPES_AUDIO: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};
/** Délai au-delà duquel un enregistrement non traité est supprimé d'office. */
export const DUREE_MAX_AUDIO_MS = 72 * 3600_000;

export const dossierAudio = () => resolve(process.env.AUDIO_DIR ?? "donnees/audio");

/** Nom du fichier : <session>-<aléa>.<extension>.chiffre (le type sert à la transcription). */
export async function enregistrerAudio(sessionId: string, audio: Buffer, typeMime: string): Promise<string> {
  const ext = TYPES_AUDIO[typeMime.split(";")[0].trim()];
  if (!ext) throw Object.assign(new Error("Format audio non pris en charge (webm, ogg, m4a, mp3 ou wav)."), { statusCode: 400 });
  await mkdir(dossierAudio(), { recursive: true, mode: 0o700 });
  const nom = `${sessionId}-${randomUUID().slice(0, 8)}.${ext}.chiffre`;
  await writeFile(join(dossierAudio(), nom), chiffrer(audio), { mode: 0o600 });
  return nom;
}

export async function lireAudio(nom: string): Promise<{ audio: Buffer; typeMime: string; nomFichier: string }> {
  if (!/^[0-9a-f-]+\.[a-z0-9]+\.chiffre$/.test(nom)) throw new Error("Nom de fichier audio invalide.");
  const ext = nom.split(".")[1];
  const typeMime = Object.entries(TYPES_AUDIO).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
  return { audio: dechiffrer(await readFile(join(dossierAudio(), nom))), typeMime, nomFichier: `rdv.${ext}` };
}

export async function supprimerFichierAudio(nom: string | null | undefined) {
  if (nom && /^[0-9a-f-]+\.[a-z0-9]+\.chiffre$/.test(nom)) await rm(join(dossierAudio(), nom), { force: true });
}

/** Purge l'audio d'une session : fichier supprimé, date de purge tracée. */
export async function purgerAudioSession(prisma: Pick<PrismaClient, "sessionRDV">, sessionId: string) {
  const s = await prisma.sessionRDV.findUnique({ where: { id: sessionId }, select: { audioFichier: true } });
  if (!s?.audioFichier) return false;
  await supprimerFichierAudio(s.audioFichier);
  await prisma.sessionRDV.update({ where: { id: sessionId }, data: { audioFichier: null, audioPurgeLe: new Date() } });
  return true;
}

/** Supprime les enregistrements déposés depuis plus de 72 h (rendez-vous abandonnés). */
export async function purgerAudiosAnciens(prisma: PrismaClient, maintenant = new Date()) {
  const anciens = await prisma.sessionRDV.findMany({ where: { audioFichier: { not: null }, audioDeposeLe: { lt: new Date(maintenant.getTime() - DUREE_MAX_AUDIO_MS) } }, select: { id: true } });
  for (const s of anciens) await purgerAudioSession(prisma, s.id);
  return anciens.length;
}
