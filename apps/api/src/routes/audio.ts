// Enregistrement audio d'un rendez-vous sur place : dépôt chiffré, transcription, purge.
import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { erreur } from "../stockStore.js";
import { societeActive } from "../societes.js";
import { enregistrerAudio, lireAudio, purgerAudioSession, purgerAudiosAnciens, supprimerFichierAudio } from "../audioStore.js";
import { ChiffrementNonConfigure } from "../securite/chiffrement.js";
import { TranscriptionIndisponible, TranscriptionNonConfiguree, type Transcripteur } from "../ia/transcription.js";

const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
const id = z.object({ id: z.string().uuid() });
/** Session de RDV de la société active (404 sinon). */
const deLaSociete = (sid: string) => ({ id: sid, activite: { societeId: societeActive().id } });
const TAILLE_MAX = 300 * 1024 * 1024; // environ 5 h en Opus à 128 kbit/s

export function routesAudio(app: FastifyInstance, prisma: PrismaClient, transcripteur: Transcripteur, options: { purgeAuto: boolean }) {
  if (options.purgeAuto) {
    const minuterie = setInterval(() => purgerAudiosAnciens(prisma).catch((e) => app.log.error(e)), 3600_000);
    minuterie.unref();
    app.addHook("onClose", async () => clearInterval(minuterie));
    app.addHook("onReady", async () => { await purgerAudiosAnciens(prisma).catch((e) => app.log.error(e)); });
  }

  /** Dépose l'enregistrement (accord du client obligatoire). Il remplace un éventuel enregistrement précédent. */
  app.post("/api/rdv/:id/audio", async (req, reply) => {
    const { id: sid } = id.parse(req.params);
    const s = await prisma.sessionRDV.findFirst({ where: deLaSociete(sid) });
    if (!s) throw erreur(404, "Rendez-vous introuvable.");
    if (s.consentement === "REFUS") throw erreur(409, "Le client a refusé l'enregistrement.");
    if (s.statut === "VALIDEE") throw erreur(409, "Ce rendez-vous est déjà validé.");
    const f = await req.file({ limits: { fileSize: TAILLE_MAX, files: 1 } });
    if (!f) throw erreur(400, "Aucun enregistrement reçu.");
    const audio = await f.toBuffer().catch(() => { throw erreur(413, "Enregistrement trop volumineux (300 Mo au plus)."); });
    if (f.file.truncated) throw erreur(413, "Enregistrement trop volumineux (300 Mo au plus).");
    if (audio.length < 1000) throw erreur(400, "Enregistrement vide ou trop court.");
    let nom: string;
    try {
      nom = await enregistrerAudio(sid, audio, f.mimetype);
    } catch (e) {
      if (e instanceof ChiffrementNonConfigure) return reply.code(503).send({ message: e.message });
      throw e;
    }
    await supprimerFichierAudio(s.audioFichier);
    await prisma.$transaction(async (tx) => {
      await tx.sessionRDV.update({ where: { id: sid }, data: { audioFichier: nom, audioDeposeLe: new Date(), audioPurgeLe: null } });
      await journaliser(tx, { utilisateur, action: "depot_audio_rdv", objet: "SessionRDV", objetId: sid, apres: { octets: audio.length, type: f.mimetype } });
    });
    return reply.code(201).send({ octets: audio.length });
  });

  /** Transcrit l'enregistrement déposé. Le texte est renvoyé pour relecture ; l'audio reste jusqu'à l'analyse. */
  app.post("/api/rdv/:id/transcrire", async (req, reply) => {
    const { id: sid } = id.parse(req.params);
    const s = await prisma.sessionRDV.findFirst({ where: deLaSociete(sid) });
    if (!s) throw erreur(404, "Rendez-vous introuvable.");
    if (!s.audioFichier) throw erreur(409, "Aucun enregistrement en attente pour ce rendez-vous.");
    try {
      const { audio, typeMime, nomFichier } = await lireAudio(s.audioFichier);
      const texte = await transcripteur.transcrire(audio, typeMime, nomFichier);
      await prisma.$transaction((tx) => journaliser(tx, { utilisateur, action: "transcription_audio_rdv", objet: "SessionRDV", objetId: sid, apres: { service: transcripteur.nom, caracteres: texte.length } }));
      return { texte, service: transcripteur.nom };
    } catch (e) {
      if (e instanceof TranscriptionNonConfiguree || e instanceof ChiffrementNonConfigure) return reply.code(503).send({ message: e.message });
      if (e instanceof TranscriptionIndisponible) return reply.code(502).send({ message: e.message });
      throw e;
    }
  });

  /** Supprime l'enregistrement sans attendre (le commercial y renonce). */
  app.delete("/api/rdv/:id/audio", async (req, reply) => {
    const { id: sid } = id.parse(req.params);
    if (!(await prisma.sessionRDV.findFirst({ where: deLaSociete(sid), select: { id: true } }))) throw erreur(404, "Rendez-vous introuvable.");
    if (await purgerAudioSession(prisma, sid)) await prisma.$transaction((tx) => journaliser(tx, { utilisateur, action: "purge_audio_rdv", objet: "SessionRDV", objetId: sid }));
    return reply.code(204).send();
  });
}
