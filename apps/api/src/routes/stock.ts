import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { arrondiQuantite, coutMoyenPondere, normaliserSerie, resteAPreparer } from "../domain/stock.js";
import { articleStocke, depotDuStock, entrer, erreur, quantiteEnStock, sortir, verrouillerArticle } from "../stockStore.js";
import { societeActive } from "../societes.js";

const quantite = z.number().positive().max(1_000_000);
const ligneStock = z.object({ articleId: z.string().uuid(), quantite, numerosSerie: z.array(z.string().max(80)).max(1000).optional() });

export function routesStock(app: FastifyInstance, prisma: PrismaClient) {
  const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)

  // Stock de la société active : dépôts de la société source du stock (elle-même, ou celle dont elle l'emprunte).
  const stock = () => societeActive().idStock;
  const dansLeStock = () => ({ depot: { societeId: stock() } });
  /** Numéros de série passés par le stock de la société (en stock, livrés ou sortis). */
  const seriesDuStock = (): Prisma.NumeroSerieWhereInput => ({ OR: [{ depot: { societeId: stock() } }, { mouvements: { some: dansLeStock() } }] });

  app.get("/api/depots", async () => prisma.depot.findMany({ where: { societeId: stock() }, orderBy: { code: "asc" } }));

  app.post("/api/depots", async (req, reply) => {
    const data = z.object({ code: z.string().min(1).max(20).transform((c) => c.toUpperCase()), libelle: z.string().min(1).max(100) }).parse(req.body);
    const d = await prisma.$transaction(async (tx) => {
      const d = await tx.depot.create({ data: { ...data, societeId: stock() } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Depot", objetId: d.id, apres: d });
      return d;
    });
    return reply.code(201).send(d);
  });

  /** Quantités réservées : reste à préparer des commandes en cours des sociétés qui sortent de ce stock, par article. */
  async function reserves(articleIds?: string[]) {
    const lignes = await prisma.lignePiece.findMany({
      where: { type: "ARTICLE", articleId: articleIds ? { in: articleIds } : { not: null }, piece: { type: "COMMANDE", statut: "EN_COURS", societeId: { in: societeActive().societesDuStock } } },
      select: { articleId: true, quantite: true, lignesPreparation: { where: { preparation: { statut: "VALIDEE" } }, select: { quantitePreparee: true } } },
    });
    const r = new Map<string, number>();
    for (const l of lignes) {
      const reste = resteAPreparer(Number(l.quantite), l.lignesPreparation.map((p) => Number(p.quantitePreparee)));
      r.set(l.articleId!, arrondiQuantite((r.get(l.articleId!) ?? 0) + reste));
    }
    return r;
  }

  /** État du stock des articles stockés : quantité par dépôt, réservé, disponible, valeur au coût moyen. */
  app.get("/api/stock", async (req) => {
    const { q, depotId, alertes } = z.object({ q: z.string().optional(), depotId: z.string().uuid().optional(), alertes: z.enum(["oui"]).optional() }).parse(req.query);
    const articles = await prisma.article.findMany({
      where: { type: "STOCKE", societeId: societeActive().idCatalogue, ...(q ? { OR: [{ designation: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { referenceNormalisee: { contains: q.toUpperCase().replace(/[\s\-_.\/]/g, "") } }] } : {}) },
      select: { id: true, code: true, designation: true, marque: true, suiviSerie: true, actif: true, prixAchatHT: true },
      orderBy: { designation: "asc" },
      take: 500,
    });
    const ids = articles.map((a) => a.id);
    const [sommes, entrees, depots, res] = await Promise.all([
      prisma.mouvementStock.groupBy({ by: ["articleId", "depotId"], where: { articleId: { in: ids }, ...dansLeStock() }, _sum: { quantite: true } }),
      prisma.mouvementStock.findMany({ where: { articleId: { in: ids }, motif: "RECEPTION", ...dansLeStock() }, select: { articleId: true, quantite: true, prixUnitaireHT: true } }),
      prisma.depot.findMany({ where: { societeId: stock() }, select: { id: true, code: true } }),
      reserves(ids),
    ]);
    const resultat = articles.map((a) => {
      const parDepot = Object.fromEntries(depots.map((d) => [d.code, arrondiQuantite(Number(sommes.find((s) => s.articleId === a.id && s.depotId === d.id)?._sum.quantite ?? 0))]));
      const total = depotId ? arrondiQuantite(Number(sommes.find((s) => s.articleId === a.id && s.depotId === depotId)?._sum.quantite ?? 0)) : arrondiQuantite(Object.values(parDepot).reduce((s, v) => s + v, 0));
      const cout = coutMoyenPondere(entrees.filter((e) => e.articleId === a.id).map((e) => ({ quantite: Number(e.quantite), prixUnitaireHT: e.prixUnitaireHT == null ? null : Number(e.prixUnitaireHT) }))) ?? (a.prixAchatHT == null ? null : Number(a.prixAchatHT));
      const reserve = res.get(a.id) ?? 0;
      return { ...a, prixAchatHT: a.prixAchatHT == null ? null : Number(a.prixAchatHT), parDepot, enStock: total, reserve, disponible: arrondiQuantite(total - reserve), coutMoyen: cout, valeur: cout == null ? null : Math.round(total * cout * 100) / 100 };
    });
    return alertes ? resultat.filter((r) => r.disponible < 0) : resultat;
  });

  app.get("/api/stock/articles/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const article = await prisma.article.findFirst({ where: { id, societeId: societeActive().idCatalogue }, select: { id: true, code: true, designation: true, suiviSerie: true, type: true, garantieMois: true } });
    if (!article) return reply.code(404).send({ message: "Article introuvable." });
    const [depots, mouvements, series, res] = await Promise.all([
      prisma.depot.findMany({ where: { societeId: stock() }, orderBy: { code: "asc" } }),
      prisma.mouvementStock.findMany({ where: { articleId: id, ...dansLeStock() }, orderBy: { date: "desc" }, take: 300, include: { depot: { select: { code: true } }, numeroSerie: { select: { numero: true } } } }),
      prisma.numeroSerie.findMany({ where: { articleId: id, ...seriesDuStock() }, orderBy: [{ statut: "asc" }, { numero: "asc" }], include: { depot: { select: { code: true } } } }),
      reserves([id]),
    ]);
    const parDepot = [];
    for (const d of depots) parDepot.push({ depotId: d.id, code: d.code, libelle: d.libelle, quantite: await quantiteEnStock(prisma, id, d.id) });
    return {
      article,
      parDepot,
      reserve: res.get(id) ?? 0,
      mouvements: mouvements.map((m) => ({ ...m, quantite: Number(m.quantite), prixUnitaireHT: m.prixUnitaireHT == null ? null : Number(m.prixUnitaireHT) })),
      series,
    };
  });

  app.get("/api/stock/mouvements", async (req) => {
    const { depotId, motif } = z.object({ depotId: z.string().uuid().optional(), motif: z.string().optional() }).parse(req.query);
    const m = await prisma.mouvementStock.findMany({
      where: { ...dansLeStock(), ...(depotId ? { depotId } : {}), ...(motif ? { motif: motif as never } : {}) },
      orderBy: { date: "desc" },
      take: 300,
      include: { article: { select: { code: true, designation: true } }, depot: { select: { code: true } }, numeroSerie: { select: { numero: true } } },
    });
    return m.map((x) => ({ ...x, quantite: Number(x.quantite), prixUnitaireHT: x.prixUnitaireHT == null ? null : Number(x.prixUnitaireHT) }));
  });

  /** Réception fournisseur : entrée en stock, avec numéros de série pour les articles suivis. */
  app.post("/api/stock/receptions", async (req, reply) => {
    const data = z
      .object({ depotId: z.string().uuid(), fournisseurId: z.string().uuid().nullish(), reference: z.string().max(80).nullish(), commentaire: z.string().max(500).nullish(), lignes: z.array(ligneStock.extend({ prixUnitaireHT: z.number().min(0).nullish() })).min(1).max(200) })
      .parse(req.body);
    const groupe = randomUUID();
    await prisma.$transaction(async (tx) => {
      for (const l of data.lignes) await entrer(tx, { ...l, depotId: data.depotId, motif: "RECEPTION", reference: data.reference, commentaire: data.commentaire, fournisseurId: data.fournisseurId, groupe, utilisateur });
      await journaliser(tx, { utilisateur, action: "reception", objet: "Stock", objetId: groupe, apres: data });
    }, { timeout: 30_000 });
    return reply.code(201).send({ groupe, lignes: data.lignes.length });
  });

  /** Sortie hors vente : casse, perte, matériel utilisé en interne. */
  app.post("/api/stock/sorties", async (req, reply) => {
    const data = z.object({ depotId: z.string().uuid(), commentaire: z.string().min(3, "Indiquez la raison de la sortie.").max(500), lignes: z.array(ligneStock).min(1).max(200) }).parse(req.body);
    const groupe = randomUUID();
    await prisma.$transaction(async (tx) => {
      for (const l of data.lignes) await sortir(tx, { ...l, depotId: data.depotId, motif: "CASSE", commentaire: data.commentaire, groupe, utilisateur, statutSerie: "HORS_STOCK" });
      await journaliser(tx, { utilisateur, action: "sortie", objet: "Stock", objetId: groupe, apres: data });
    });
    return reply.code(201).send({ groupe });
  });

  /** Retour client : remet en stock du matériel livré (les numéros de série redeviennent « en stock »). */
  app.post("/api/stock/retours", async (req, reply) => {
    const data = z.object({ depotId: z.string().uuid(), reference: z.string().max(80).nullish(), commentaire: z.string().max(500).nullish(), lignes: z.array(ligneStock).min(1).max(200) }).parse(req.body);
    const groupe = randomUUID();
    await prisma.$transaction(async (tx) => {
      for (const l of data.lignes) await entrer(tx, { ...l, depotId: data.depotId, motif: "RETOUR", reference: data.reference, commentaire: data.commentaire, groupe, utilisateur, retourAutorise: true });
      await journaliser(tx, { utilisateur, action: "retour", objet: "Stock", objetId: groupe, apres: data });
    });
    return reply.code(201).send({ groupe });
  });

  /** Transfert entre dépôts : une sortie et une entrée liées. */
  app.post("/api/stock/transferts", async (req, reply) => {
    const data = z.object({ depotSourceId: z.string().uuid(), depotDestinationId: z.string().uuid(), commentaire: z.string().max(500).nullish(), lignes: z.array(ligneStock).min(1).max(200) }).parse(req.body);
    if (data.depotSourceId === data.depotDestinationId) throw erreur(400, "Choisissez deux dépôts différents.");
    const groupe = randomUUID();
    await prisma.$transaction(async (tx) => {
      for (const l of data.lignes) {
        await sortir(tx, { ...l, depotId: data.depotSourceId, motif: "TRANSFERT", commentaire: data.commentaire, groupe, utilisateur, statutSerie: "HORS_STOCK" });
        await entrer(tx, { ...l, depotId: data.depotDestinationId, motif: "TRANSFERT", commentaire: data.commentaire, groupe, utilisateur, retourAutorise: true });
      }
      await journaliser(tx, { utilisateur, action: "transfert", objet: "Stock", objetId: groupe, apres: data });
    });
    return reply.code(201).send({ groupe });
  });

  /** Inventaire d'un article non suivi par série : enregistre l'écart entre le compté et le théorique. */
  app.post("/api/stock/inventaire", async (req, reply) => {
    const data = z.object({ depotId: z.string().uuid(), articleId: z.string().uuid(), quantiteComptee: z.number().min(0).max(1_000_000), commentaire: z.string().max(500).nullish() }).parse(req.body);
    const ecart = await prisma.$transaction(async (tx) => {
      await depotDuStock(tx, data.depotId);
      const a = await articleStocke(tx, data.articleId);
      if (a.suiviSerie) throw erreur(400, `${a.code} est suivi par numéro de série : faites une réception, une sortie ou un retour avec les numéros concernés.`);
      await verrouillerArticle(tx, a.id);
      const theorique = await quantiteEnStock(tx, a.id, data.depotId);
      const ecart = arrondiQuantite(data.quantiteComptee - theorique);
      if (ecart !== 0) {
        await tx.mouvementStock.create({ data: { motif: "INVENTAIRE", articleId: a.id, depotId: data.depotId, quantite: ecart, commentaire: data.commentaire ?? `Inventaire : ${data.quantiteComptee} compté(s), ${theorique} attendu(s)`, utilisateur } });
        await journaliser(tx, { utilisateur, action: "inventaire", objet: "Stock", objetId: a.id, avant: { quantite: theorique }, apres: { quantite: data.quantiteComptee } });
      }
      return ecart;
    });
    return reply.code(201).send({ ecart });
  });

  /** Recherche d'un numéro de série : où il est, à qui il a été livré, jusqu'à quand il est garanti. */
  app.get("/api/series", async (req) => {
    const { q, articleId, statut, depotId } = z.object({ q: z.string().optional(), articleId: z.string().uuid().optional(), statut: z.enum(["EN_STOCK", "LIVRE", "HORS_STOCK"]).optional(), depotId: z.string().uuid().optional() }).parse(req.query);
    const series = await prisma.numeroSerie.findMany({
      where: { ...seriesDuStock(), ...(q ? { numero: { contains: normaliserSerie(q) } } : {}), ...(articleId ? { articleId } : {}), ...(statut ? { statut } : {}), ...(depotId ? { depotId } : {}) },
      include: { article: { select: { id: true, code: true, designation: true } }, depot: { select: { code: true } } },
      orderBy: { numero: "asc" },
      take: 300,
    });
    // Client et commande affichés seulement s'ils sont visibles de la société active.
    const clients = new Map((await prisma.tiers.findMany({ where: { societeId: societeActive().idClients, id: { in: series.map((s) => s.clientId).filter((c): c is string => !!c) } }, select: { id: true, code: true, raisonSociale: true } })).map((c) => [c.id, c]));
    const pieces = new Map((await prisma.pieceVente.findMany({ where: { societeId: societeActive().id, id: { in: series.map((s) => s.pieceId).filter((c): c is string => !!c) } }, select: { id: true, numero: true } })).map((p) => [p.id, p]));
    return series.map((s) => ({ ...s, client: s.clientId ? clients.get(s.clientId) ?? null : null, piece: s.pieceId ? pieces.get(s.pieceId) ?? null : null }));
  });
}
