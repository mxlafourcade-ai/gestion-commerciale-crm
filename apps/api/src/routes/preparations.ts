import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { arrondiQuantite, resteAPreparer } from "../domain/stock.js";
import { depotDuStock, erreur, quantiteEnStock, sortir } from "../stockStore.js";
import { societeActive } from "../societes.js";
import { incrementerCompteur, pieceDeLaSociete } from "./pieces.js";

async function numeroPreparation(tx: Prisma.TransactionClient, date: Date) {
  const annee = date.getFullYear();
  const valeur = await incrementerCompteur(tx, `PREPARATION-${annee}`);
  return `PREP-${annee}-${String(valeur).padStart(5, "0")}`;
}

/** Lignes d'une commande qui restent à sortir du stock (articles stockés uniquement). */
async function resteCommande(tx: Prisma.TransactionClient, commandeId: string) {
  const lignes = await tx.lignePiece.findMany({
    where: { pieceId: commandeId, type: "ARTICLE", article: { type: "STOCKE" } },
    orderBy: { ordre: "asc" },
    include: { lignesPreparation: { where: { preparation: { statut: "VALIDEE" } }, select: { quantitePreparee: true } } },
  });
  return lignes.map((l) => ({ ligne: l, reste: resteAPreparer(Number(l.quantite), l.lignesPreparation.map((p) => Number(p.quantitePreparee))) }));
}

export function routesPreparations(app: FastifyInstance, prisma: PrismaClient) {
  const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
  const inclure = {
    commande: { select: { id: true, numero: true, statut: true, clientId: true, clientNom: true, clientAdresse: true, clientCodePostal: true, clientVille: true, referenceClient: true, objet: true } },
    depot: true,
    lignes: { include: { article: { select: { id: true, code: true, designation: true, suiviSerie: true, unite: true } }, lignePiece: { select: { ordre: true, designation: true, quantite: true } }, series: { include: { numeroSerie: { select: { numero: true, finGarantie: true } } } } } },
  } as const;

  type Prep = Prisma.OrdrePreparationGetPayload<{ include: typeof inclure }>;
  const presenter = (p: Prep) => ({
    ...p,
    lignes: [...p.lignes]
      .sort((a, b) => a.lignePiece.ordre - b.lignePiece.ordre)
      .map((l) => ({ ...l, quantiteDemandee: Number(l.quantiteDemandee), quantitePreparee: Number(l.quantitePreparee), lignePiece: { ...l.lignePiece, quantite: Number(l.lignePiece.quantite) }, series: l.series.map((s) => s.numeroSerie) })),
  });

  app.get("/api/preparations", async (req) => {
    const { statut, commandeId } = z.object({ statut: z.enum(["A_PREPARER", "VALIDEE", "ANNULEE"]).optional(), commandeId: z.string().uuid().optional() }).parse(req.query);
    const p = await prisma.ordrePreparation.findMany({
      where: { societeId: societeActive().id, ...(statut ? { statut } : {}), ...(commandeId ? { commandeId } : {}) },
      orderBy: { numero: "desc" },
      take: 300,
      include: { commande: { select: { id: true, numero: true, clientNom: true } }, depot: { select: { code: true } }, _count: { select: { lignes: true } } },
    });
    return p;
  });

  /** Ordre de préparation avec, pour chaque ligne, le stock du dépôt et les numéros de série disponibles. */
  app.get("/api/preparations/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const p = await prisma.ordrePreparation.findFirst({ where: { id, societeId: societeActive().id }, include: inclure });
    if (!p) return reply.code(404).send({ message: "Ordre de préparation introuvable." });
    const lignes = [];
    for (const l of presenter(p).lignes) {
      const enStock = await quantiteEnStock(prisma, l.articleId, p.depotId);
      const seriesDisponibles = l.article.suiviSerie
        ? (await prisma.numeroSerie.findMany({ where: { articleId: l.articleId, depotId: p.depotId, statut: "EN_STOCK" }, select: { numero: true }, orderBy: { dateEntree: "asc" } })).map((s) => s.numero)
        : [];
      lignes.push({ ...l, enStock, seriesDisponibles });
    }
    return { ...presenter(p), lignes };
  });

  /** Crée l'ordre de préparation d'une commande pour tout ce qui reste à sortir du stock. */
  app.post("/api/pieces/:id/preparations", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { depotId, commentaire } = z.object({ depotId: z.string().uuid().optional(), commentaire: z.string().max(500).nullish() }).parse(req.body ?? {});
    const p = await prisma.$transaction(async (tx) => {
      const commande = await pieceDeLaSociete(tx, id);
      if (!commande || commande.type !== "COMMANDE") throw erreur(404, "Commande introuvable.");
      if (commande.statut !== "EN_COURS") throw erreur(409, `La commande ${commande.numero} n'est plus à préparer (statut ${commande.statut.toLowerCase()}).`);
      const enCours = await tx.ordrePreparation.findFirst({ where: { commandeId: id, statut: "A_PREPARER" } });
      if (enCours) throw erreur(409, `Un ordre de préparation est déjà en cours pour cette commande : ${enCours.numero}.`);
      // La préparation sort du stock de la société (le sien, ou celui qu'elle emprunte).
      const depot = depotId ? await depotDuStock(tx, depotId) : await tx.depot.findFirst({ where: { actif: true, societeId: societeActive().idStock }, orderBy: { createdAt: "asc" } });
      if (!depot) throw erreur(400, "Dépôt introuvable.");
      const restes = (await resteCommande(tx, id)).filter((r) => r.reste > 0);
      if (!restes.length) throw erreur(409, "Rien à préparer : aucun article stocké ne reste à sortir pour cette commande.");
      const date = new Date();
      const prep = await tx.ordrePreparation.create({
        data: {
          societeId: societeActive().id,
          numero: await numeroPreparation(tx, date),
          date,
          commandeId: id,
          depotId: depot.id,
          commentaire,
          lignes: { create: restes.map((r) => ({ lignePieceId: r.ligne.id, articleId: r.ligne.articleId!, quantiteDemandee: r.reste })) },
        },
        include: inclure,
      });
      await journaliser(tx, { utilisateur, action: "creation", objet: "OrdrePreparation", objetId: prep.id, apres: prep });
      return prep;
    });
    return reply.code(201).send(presenter(p));
  });

  /**
   * Valide la préparation : sort du stock les quantités préparées (avec leurs numéros de série),
   * puis passe la commande en « préparée » s'il ne reste plus rien à sortir.
   */
  app.post("/api/preparations/:id/valider", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { lignes } = z
      .object({ lignes: z.array(z.object({ id: z.string().uuid(), quantitePreparee: z.number().min(0).max(1_000_000), numerosSerie: z.array(z.string().max(80)).max(1000).optional() })) })
      .parse(req.body);
    const p = await prisma.$transaction(
      async (tx) => {
        const prep = await tx.ordrePreparation.findFirst({ where: { id, societeId: societeActive().id }, include: { lignes: { include: { article: true } }, commande: true } });
        if (!prep) throw erreur(404, "Ordre de préparation introuvable.");
        if (prep.statut !== "A_PREPARER") throw erreur(409, `L'ordre ${prep.numero} est déjà ${prep.statut === "VALIDEE" ? "validé" : "annulé"}.`);
        if (prep.commande.statut !== "EN_COURS") throw erreur(409, `La commande ${prep.commande.numero} n'est plus à préparer.`);
        let total = 0;
        for (const l of prep.lignes) {
          const saisie = lignes.find((s) => s.id === l.id);
          const qte = arrondiQuantite(saisie?.quantitePreparee ?? 0);
          if (qte > Number(l.quantiteDemandee)) throw erreur(400, `${l.article.code} : ${qte} préparé(s) pour ${Number(l.quantiteDemandee)} demandé(s).`);
          if (qte > 0) {
            const sorties = await sortir(tx, {
              articleId: l.articleId,
              quantite: qte,
              numerosSerie: saisie?.numerosSerie,
              depotId: prep.depotId,
              motif: "PREPARATION",
              reference: prep.commande.numero,
              pieceId: prep.commandeId,
              preparationId: prep.id,
              clientId: prep.commande.clientId,
              statutSerie: "LIVRE",
              utilisateur,
            });
            if (sorties.length) await tx.lignePreparationSerie.createMany({ data: sorties.map((s) => ({ ligneId: l.id, numeroSerieId: s.id })) });
          }
          await tx.lignePreparation.update({ where: { id: l.id }, data: { quantitePreparee: qte } });
          total += qte;
        }
        if (total === 0) throw erreur(400, "Indiquez au moins une quantité préparée.");
        await tx.ordrePreparation.update({ where: { id }, data: { statut: "VALIDEE", dateValidation: new Date() } });
        const toutPrepare = (await resteCommande(tx, prep.commandeId)).every((r) => r.reste === 0);
        if (toutPrepare) await tx.pieceVente.update({ where: { id: prep.commandeId }, data: { statut: "PREPAREE" } });
        const final = await tx.ordrePreparation.findUniqueOrThrow({ where: { id }, include: inclure });
        await journaliser(tx, { utilisateur, action: "validation", objet: "OrdrePreparation", objetId: id, apres: { ...final, commandePreparee: toutPrepare } });
        return final;
      },
      { timeout: 30_000 },
    );
    return reply.send(presenter(p));
  });

  app.post("/api/preparations/:id/annuler", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const p = await prisma.$transaction(async (tx) => {
      const prep = await tx.ordrePreparation.findFirst({ where: { id, societeId: societeActive().id } });
      if (!prep) throw erreur(404, "Ordre de préparation introuvable.");
      if (prep.statut !== "A_PREPARER") throw erreur(409, "Seul un ordre à préparer peut être annulé.");
      const p = await tx.ordrePreparation.update({ where: { id }, data: { statut: "ANNULEE" }, include: inclure });
      await journaliser(tx, { utilisateur, action: "statut:ANNULEE", objet: "OrdrePreparation", objetId: id, avant: { statut: prep.statut }, apres: { statut: "ANNULEE" } });
      return p;
    });
    return reply.send(presenter(p));
  });
}
