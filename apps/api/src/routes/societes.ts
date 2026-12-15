// Sociétés : société active (« Votre société », en-tête des pièces), choix de la société de travail
// et administration des sociétés (création avec le partage des référentiels, définitif).
import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { utilisateurCourant } from "../auth/contexte.js";
import { empreinteJeton } from "../auth/motDePasse.js";
import { sirenValide } from "../domain/identifiants.js";
import { erreur } from "../stockStore.js";
import { initialiserSociete, problemePartage, REFERENTIELS, societeActive } from "../societes.js";
import { COOKIE } from "./utilisateurs.js";

const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)

// Informations d'une société, sans valeurs par défaut : une modification partielle n'écrase rien.
const champsInfos = z.object({
  raisonSociale: z.string().trim().min(1).max(200),
  siren: z.string().regex(/^\d{9}$/, "SIREN : 9 chiffres.").refine(sirenValide, "SIREN invalide (clé de contrôle).").nullish(),
  tvaIntracom: z.string().max(20).nullish(),
  adresse: z.string().max(200).nullish(),
  codePostal: z.string().max(10).nullish(),
  ville: z.string().max(100).nullish(),
});
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,12}$/, "Code société : 1 à 12 lettres sans accent, chiffres ou tirets (ex. IT, GL).");
const source = z.string().uuid().nullish();

const presenterSociete = {
  id: true, code: true, raisonSociale: true, siren: true, tvaIntracom: true, adresse: true, codePostal: true, ville: true, createdAt: true,
  clientsDeId: true, catalogueDeId: true, stockDeId: true,
  clientsDe: { select: { id: true, code: true, raisonSociale: true } },
  catalogueDe: { select: { id: true, code: true, raisonSociale: true } },
  stockDe: { select: { id: true, code: true, raisonSociale: true } },
  _count: { select: { utilisateurs: true } },
} as const;

export function routesSocietes(app: FastifyInstance, prisma: PrismaClient) {
  // ---------- Société active (en-tête des pièces, page « Votre société ») ----------

  app.get("/api/societe", async () => prisma.societe.findUnique({ where: { id: societeActive().id } }));

  app.put("/api/societe", async (req) => {
    const data = champsInfos.partial().parse(req.body);
    const id = societeActive().id;
    return prisma.$transaction(async (tx) => {
      const avant = await tx.societe.findUniqueOrThrow({ where: { id } });
      const s = await tx.societe.update({ where: { id }, data });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Societe", objetId: s.id, avant, apres: s });
      return s;
    });
  });

  // ---------- Choix de la société de travail ----------

  /** Sociétés auxquelles l'utilisateur a accès, avec la société active. */
  app.get("/api/societes", async () => {
    const moi = utilisateurCourant();
    const active = societeActive().id;
    const liste = await prisma.societe.findMany({
      where: moi ? { utilisateurs: { some: { id: moi.id } } } : undefined,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, code: true, raisonSociale: true },
    });
    return liste.map((s) => ({ ...s, active: s.id === active }));
  });

  /** Change la société active de la session (403 si l'utilisateur n'y a pas accès). */
  app.post("/api/session/societe", async (req) => {
    const { societeId } = z.object({ societeId: z.string().uuid() }).parse(req.body);
    const moi = utilisateurCourant();
    const jeton = req.cookies[COOKIE];
    if (!moi || !jeton) throw erreur(401, "Session expirée : reconnectez-vous.");
    const s = await prisma.societe.findFirst({ where: { id: societeId, utilisateurs: { some: { id: moi.id } } }, select: { id: true, code: true, raisonSociale: true } });
    if (!s) throw erreur(403, "Vous n'avez pas accès à cette société. Demandez-le à un administrateur.");
    const avant = societeActive().id;
    await prisma.$transaction(async (tx) => {
      await tx.session.update({ where: { id: empreinteJeton(jeton) }, data: { societeId: s.id } });
      await journaliser(tx, { utilisateur, action: "changement_societe", objet: "Utilisateur", objetId: moi.id, avant: { societeId: avant }, apres: { societeId: s.id, code: s.code } });
    });
    return { ...s, active: true };
  });

  // ---------- Administration des sociétés (droit « administration ») ----------

  app.get("/api/admin/societes", async () => prisma.societe.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: presenterSociete }));

  /**
   * Crée une société. Le partage des clients, du catalogue et du stock avec une autre société se choisit ici
   * et ne se modifie plus ensuite ; pièces, numérotation, règlements et comptabilité restent toujours séparés.
   */
  app.post("/api/admin/societes", async (req, reply) => {
    const data = champsInfos.extend({ code, clientsDeId: source, catalogueDeId: source, stockDeId: source }).parse(req.body);
    const moi = utilisateurCourant();
    const s = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424246)`;
      const societes = await tx.societe.findMany({ select: { id: true, code: true, clientsDeId: true, catalogueDeId: true, stockDeId: true } });
      const probleme = problemePartage(data, societes);
      if (probleme) throw erreur(400, probleme);
      if (societes.some((x) => x.code === data.code)) throw erreur(409, `Le code société « ${data.code} » est déjà pris.`);
      const cree = await tx.societe.create({
        data: {
          ...data,
          clientsDeId: data.clientsDeId ?? null,
          catalogueDeId: data.catalogueDeId ?? null,
          stockDeId: data.stockDeId ?? null,
          ...(moi ? { utilisateurs: { connect: { id: moi.id } } } : {}), // le créateur y a accès
        },
      });
      await initialiserSociete(tx, cree);
      await journaliser(tx, { utilisateur, action: "creation", objet: "Societe", objetId: cree.id, apres: cree });
      return tx.societe.findUniqueOrThrow({ where: { id: cree.id }, select: presenterSociete });
    });
    return reply.code(201).send(s);
  });

  /** Modifie les informations d'une société. Le partage des référentiels, choisi à la création, ne change pas. */
  app.put("/api/admin/societes/:id", async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const corps = (req.body ?? {}) as Record<string, unknown>;
    if (Object.keys(REFERENTIELS).some((k) => k in corps)) {
      throw erreur(409, "Le partage des clients, du catalogue et du stock est choisi à la création de la société et ne se modifie plus.");
    }
    const data = champsInfos.extend({ code }).partial().parse(corps);
    return prisma.$transaction(async (tx) => {
      const avant = await tx.societe.findUnique({ where: { id } });
      if (!avant) throw erreur(404, "Société introuvable.");
      if (data.code && data.code !== avant.code && (await tx.societe.findUnique({ where: { code: data.code } }))) throw erreur(409, `Le code société « ${data.code} » est déjà pris.`);
      const s = await tx.societe.update({ where: { id }, data });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Societe", objetId: id, avant, apres: s });
      return tx.societe.findUniqueOrThrow({ where: { id }, select: presenterSociete });
    });
  });
}
