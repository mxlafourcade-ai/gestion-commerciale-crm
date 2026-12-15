// Liaison des comptes Microsoft 365, agenda Outlook et transcriptions Teams.
import type { FastifyInstance, FastifyReply } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { utilisateurCourant } from "../auth/contexte.js";
import { erreur } from "../stockStore.js";
import { societeActive } from "../societes.js";
import { lireVtt } from "../domain/rdv.js";
import { ChiffrementNonConfigure } from "../securite/chiffrement.js";
import { configMicrosoft, ErreurMicrosoft, MicrosoftNonConfigure, MicrosoftNonRelie, pkce, type ServiceMicrosoft } from "../microsoft/graph.js";

const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
const id = z.object({ id: z.string().uuid() });

function moi() {
  const u = utilisateurCourant();
  if (!u) throw erreur(401, "Session expirée : reconnectez-vous.");
  return u;
}

/** Traduit les erreurs Microsoft en réponses claires. */
async function avecMicrosoft<T>(reply: FastifyReply, f: () => Promise<T>): Promise<T | FastifyReply> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof MicrosoftNonConfigure || e instanceof ChiffrementNonConfigure) return reply.code(503).send({ message: e.message });
    if (e instanceof MicrosoftNonRelie) return reply.code(409).send({ message: e.message });
    if (e instanceof ErreurMicrosoft) return reply.code(e.statut === 401 ? 409 : e.statut).send({ message: e.message });
    throw e;
  }
}

export function routesMicrosoft(app: FastifyInstance, prisma: PrismaClient, ms: ServiceMicrosoft) {
  app.get("/api/microsoft/etat", async () => {
    const compte = await prisma.compteMicrosoft.findUnique({ where: { utilisateurId: moi().id }, select: { email: true, relieLe: true } });
    return { configure: configMicrosoft().configure, compte };
  });

  /** Démarre la liaison : redirige vers la page de connexion Microsoft. */
  app.get("/api/microsoft/connexion", async (_req, reply) => {
    const u = moi();
    const c = configMicrosoft();
    if (!c.configure) return reply.redirect(`/parametres/microsoft?resultat=${encodeURIComponent(new MicrosoftNonConfigure().message)}`);
    const state = randomBytes(32).toString("base64url");
    const { verificateur, defi } = pkce();
    await prisma.etatConnexionMicrosoft.deleteMany({ where: { expire: { lt: new Date() } } });
    await prisma.etatConnexionMicrosoft.create({ data: { id: state, utilisateurId: u.id, verificateur, expire: new Date(Date.now() + 10 * 60_000) } });
    return reply.redirect(ms.urlAutorisation(state, defi));
  });

  /**
   * Retour de Microsoft (route publique : le cookie de session, SameSite strict, n'est pas envoyé au retour
   * d'un autre site). L'utilisateur est retrouvé par l'état à usage unique créé au départ.
   */
  app.get("/api/microsoft/retour", async (req, reply) => {
    const q = z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional(), error_description: z.string().optional() }).parse(req.query);
    const aller = (resultat: string) => reply.redirect(`${configMicrosoft().urlPublique}/parametres/microsoft?resultat=${encodeURIComponent(resultat)}`);
    const etat = q.state ? await prisma.etatConnexionMicrosoft.findUnique({ where: { id: q.state } }) : null;
    if (etat) await prisma.etatConnexionMicrosoft.delete({ where: { id: etat.id } });
    if (!etat || etat.expire < new Date()) return aller("Liaison expirée ou invalide : recommencez.");
    if (q.error || !q.code) return aller(q.error === "access_denied" ? "Liaison annulée." : `Microsoft a refusé la liaison (${q.error ?? "code absent"}).`);
    try {
      const email = await ms.relier(etat.utilisateurId, q.code, etat.verificateur);
      await prisma.$transaction((tx) => journaliser(tx, { utilisateur: etat.utilisateurId, action: "liaison_microsoft", objet: "CompteMicrosoft", objetId: etat.utilisateurId, apres: { email } }));
      return aller("ok");
    } catch (e) {
      return aller(e instanceof Error ? e.message : "Liaison impossible.");
    }
  });

  app.post("/api/microsoft/deconnexion", async (_req, reply) => {
    const u = moi();
    await ms.delier(u.id);
    await prisma.$transaction((tx) => journaliser(tx, { utilisateur, action: "deliaison_microsoft", objet: "CompteMicrosoft", objetId: u.id }));
    return reply.code(204).send();
  });

  /** Agenda Outlook de l'utilisateur, avec les RDV déjà importés repérés. */
  app.get("/api/microsoft/agenda", async (req, reply) => {
    const q = z.object({ du: z.coerce.date(), au: z.coerce.date() }).parse(req.query);
    if (q.au.getTime() - q.du.getTime() > 62 * 86400_000) throw erreur(400, "Période de deux mois au plus.");
    return avecMicrosoft(reply, async () => {
      const evenements = await ms.agenda(moi().id, q.du, q.au);
      const deja = await prisma.activite.findMany({ where: { societeId: societeActive().id, outlookEventId: { in: evenements.map((e) => e.id) } }, select: { id: true, outlookEventId: true } });
      return evenements.map((e) => ({ ...e, activiteId: deja.find((d) => d.outlookEventId === e.id)?.id ?? null }));
    });
  });

  /** Place (ou met à jour) un RDV dans l'agenda Outlook de l'utilisateur, avec une réunion Teams si demandé ; invite le contact. */
  app.post("/api/activites/:id/outlook", async (req, reply) => {
    const { id: aid } = id.parse(req.params);
    const { teams, inviterContact } = z.object({ teams: z.boolean(), inviterContact: z.boolean() }).parse(req.body);
    const a = await prisma.activite.findFirst({ where: { id: aid, societeId: societeActive().id }, include: { contact: true, tiers: { select: { raisonSociale: true } } } });
    if (!a || !["RDV", "APPEL"].includes(a.type)) throw erreur(404, "Rendez-vous introuvable.");
    return avecMicrosoft(reply, async () => {
      const participants = inviterContact && a.contact?.email ? [{ nom: a.contact.nom, email: a.contact.email }] : [];
      // Le compte rendu est une note interne : il ne part pas dans l'invitation envoyée au client.
      const description = participants.length ? null : a.compteRendu;
      const r = await ms.enregistrerEvenement(moi().id, { objet: `${a.objet} — ${a.tiers.raisonSociale}`, debut: a.date, dureeMinutes: a.dureeMinutes ?? 60, lieu: a.lieu, description, teams, participants }, a.outlookEventId);
      const maj = await prisma.$transaction(async (tx) => {
        const maj = await tx.activite.update({ where: { id: aid }, data: { outlookEventId: r.eventId, ...(r.teamsJoinUrl ? { teamsJoinUrl: r.teamsJoinUrl, lieu: "Teams" } : {}) } });
        await journaliser(tx, { utilisateur, action: "agenda_outlook", objet: "Activite", objetId: aid, apres: { outlookEventId: r.eventId, teams: !!r.teamsJoinUrl, invites: participants.length } });
        return maj;
      });
      return { ...maj, lienOutlook: r.lienOutlook };
    });
  });

  /** Récupère la transcription Teams du RDV (texte affiché pour relecture, rien n'est enregistré ici). */
  app.post("/api/rdv/:id/transcription-teams", async (req, reply) => {
    const { id: sid } = id.parse(req.params);
    const s = await prisma.sessionRDV.findFirst({ where: { id: sid, activite: { societeId: societeActive().id } }, include: { activite: { select: { teamsJoinUrl: true } } } });
    if (!s) throw erreur(404, "Rendez-vous introuvable.");
    if (s.consentement === "REFUS") throw erreur(409, "Le client a refusé l'enregistrement : la transcription ne peut pas être utilisée.");
    const lien = s.activite.teamsJoinUrl ?? z.object({ lienTeams: z.string().url().optional() }).parse(req.body ?? {}).lienTeams;
    if (!lien) throw erreur(400, "Aucun lien de réunion Teams pour ce rendez-vous : collez le lien de la réunion.");
    return avecMicrosoft(reply, async () => ({ texte: lireVtt(await ms.transcriptionTeams(moi().id, lien)) }));
  });
}
