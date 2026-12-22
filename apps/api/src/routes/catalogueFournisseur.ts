// Articles d'un fournisseur créés depuis son site : recherche des gammes, lecture des gammes choisies, création en lot.
import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { societeActive } from "../societes.js";
import { erreur } from "../stockStore.js";
import { prochainCode } from "../domain/articles.js";
import { lireSite } from "../domain/catalogueFournisseur.js";
import { LecteurCatalogue } from "../lectureCatalogue.js";
import type { ExplorateurCatalogue } from "../ia/explorationCatalogue.js";

const LOT = 100; // articles par transaction

export function routesCatalogueFournisseur(app: FastifyInstance, prisma: PrismaClient, ia: ExplorateurCatalogue, options: { reprise: boolean }): LecteurCatalogue {
  const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
  const lecteur = new LecteurCatalogue(prisma, ia, (e) => app.log.error(e));
  if (options.reprise) app.addHook("onReady", () => lecteur.reprendre());
  app.addHook("onClose", () => lecteur.fermer());

  const idParam = (params: unknown) => z.object({ id: z.string().uuid() }).parse(params).id;

  async function fournisseurActif(id: string) {
    const f = await prisma.tiers.findFirst({ where: { id, type: "FOURNISSEUR", societeId: societeActive().idClients } });
    if (!f) throw erreur(404, "Fournisseur introuvable.");
    return f;
  }

  /** Import du catalogue et du référentiel fournisseurs de la société active. */
  async function importActif(id: string) {
    const i = await prisma.importCatalogue.findFirst({ where: { id, societeId: societeActive().idCatalogue, fournisseur: { societeId: societeActive().idClients } } });
    if (!i) throw erreur(404, "Lecture de catalogue introuvable.");
    return i;
  }

  /** Fournisseur, son site, et sa dernière lecture avec l'avancement par gamme. */
  app.get("/api/fournisseurs/:id/catalogue", async (req) => {
    const f = await fournisseurActif(idParam(req.params));
    const imp = await prisma.importCatalogue.findFirst({
      where: { fournisseurId: f.id, societeId: societeActive().idCatalogue },
      orderBy: { createdAt: "desc" },
      include: { gammes: { orderBy: { ordre: "asc" }, include: { _count: { select: { lignes: true } } } } },
    });
    return {
      fournisseur: { id: f.id, code: f.code, raisonSociale: f.raisonSociale, siteWeb: f.siteWeb },
      import: imp && { ...imp, gammes: imp.gammes.map(({ _count, ...g }) => ({ ...g, nbLignes: _count.lignes })) },
    };
  });

  /** Cherche les gammes du site. Le site est retenu sur la fiche du fournisseur. */
  app.post("/api/fournisseurs/:id/catalogue", async (req, reply) => {
    const f = await fournisseurActif(idParam(req.params));
    const { site } = z.object({ site: z.string().max(500) }).parse(req.body);
    const lu = lireSite(site);
    if (!lu) throw erreur(400, "Adresse de site invalide. Exemple : www.dell.com/fr-fr");
    const societeId = societeActive().idCatalogue;
    const imp = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424247)`;
      const actif = await tx.importCatalogue.findFirst({ where: { fournisseurId: f.id, societeId, statut: { in: ["RECHERCHE_GAMMES", "LECTURE"] } }, select: { id: true } });
      if (actif) throw erreur(409, "Une lecture est déjà en cours pour ce fournisseur.");
      if (f.siteWeb !== lu.url) {
        const apres = await tx.tiers.update({ where: { id: f.id }, data: { siteWeb: lu.url } });
        await journaliser(tx, { utilisateur, action: "modification", objet: "Tiers", objetId: f.id, avant: f, apres });
      }
      const i = await tx.importCatalogue.create({ data: { societeId, fournisseurId: f.id, url: lu.url, domaine: lu.domaine } });
      await journaliser(tx, { utilisateur, action: "lecture_site", objet: "ImportCatalogue", objetId: i.id, apres: { fournisseurId: f.id, url: lu.url } });
      return i;
    });
    lecteur.lancer(imp.id);
    return reply.code(202).send({ id: imp.id });
  });

  /** Lit les articles des gammes choisies. */
  app.post("/api/fournisseurs/catalogues/:id/lire", async (req, reply) => {
    const imp = await importActif(idParam(req.params));
    const { gammeIds } = z.object({ gammeIds: z.array(z.string().uuid()).min(1, "Choisissez au moins une gamme.").max(60) }).parse(req.body);
    await prisma.$transaction(async (tx) => {
      const pris = await tx.importCatalogue.updateMany({ where: { id: imp.id, statut: "PRET" }, data: { statut: "LECTURE" } });
      if (!pris.count) throw erreur(409, "Une lecture est déjà en cours pour ce fournisseur.");
      const g = await tx.gammeCatalogue.updateMany({ where: { importId: imp.id, id: { in: gammeIds } }, data: { statut: "A_LIRE", erreur: null } });
      if (g.count !== new Set(gammeIds).size) throw erreur(400, "Gamme introuvable.");
      await journaliser(tx, { utilisateur, action: "lecture_gammes", objet: "ImportCatalogue", objetId: imp.id, apres: { gammeIds } });
    });
    lecteur.lancer(imp.id);
    return reply.code(202).send({ id: imp.id });
  });

  /** Arrête la lecture : les articles déjà trouvés restent. */
  app.post("/api/fournisseurs/catalogues/:id/arreter", async (req) => {
    const imp = await importActif(idParam(req.params));
    await lecteur.arreter(imp.id);
    await prisma.$transaction(async (tx) => {
      const lecture = await tx.importCatalogue.updateMany({ where: { id: imp.id, statut: "LECTURE" }, data: { statut: "PRET" } });
      const recherche = await tx.importCatalogue.updateMany({ where: { id: imp.id, statut: "RECHERCHE_GAMMES" }, data: { statut: "ECHEC", erreur: "Recherche arrêtée." } });
      await tx.gammeCatalogue.updateMany({ where: { importId: imp.id, statut: { in: ["A_LIRE", "EN_COURS"] } }, data: { statut: "NON_LUE" } });
      if (lecture.count + recherche.count) await journaliser(tx, { utilisateur, action: "arret", objet: "ImportCatalogue", objetId: imp.id });
    });
    return { ok: true };
  });

  /** Articles trouvés, avec l'article du catalogue qui porte déjà la même référence. */
  app.get("/api/fournisseurs/catalogues/:id/lignes", async (req) => {
    const imp = await importActif(idParam(req.params));
    const lignes = await prisma.ligneCatalogue.findMany({ where: { importId: imp.id }, orderBy: [{ gamme: { ordre: "asc" } }, { designation: "asc" }] });
    const existants = await prisma.article.findMany({
      where: { societeId: imp.societeId, referenceNormalisee: { in: lignes.map((l) => l.referenceNormalisee) } },
      select: { id: true, code: true, referenceNormalisee: true },
    });
    const parRef = new Map(existants.map((a) => [a.referenceNormalisee, { id: a.id, code: a.code }]));
    return lignes.map((l) => ({ ...l, article: parRef.get(l.referenceNormalisee) ?? null }));
  });

  /**
   * Crée les articles choisis et leur rattache le fournisseur. Une référence déjà au catalogue n'est pas recréée :
   * le fournisseur lui est seulement rattaché. Aucun prix n'est rempli : ils restent à fixer.
   */
  app.post("/api/fournisseurs/catalogues/:id/creer", async (req) => {
    const imp = await importActif(idParam(req.params));
    const { ligneIds } = z.object({ ligneIds: z.array(z.string().uuid()).min(1, "Choisissez au moins un article.").max(10_000) }).parse(req.body);
    const familles = new Map((await prisma.famille.findMany({ where: { societeId: imp.societeId }, select: { id: true, code: true } })).map((f) => [f.code, f.id]));
    const bilan = { crees: 0, rattaches: 0 };
    for (let i = 0; i < ligneIds.length; i += LOT) {
      const lot = await prisma.$transaction((tx) => creerLot(tx, imp, ligneIds.slice(i, i + LOT), familles), { timeout: 60_000, maxWait: 20_000 });
      bilan.crees += lot.crees;
      bilan.rattaches += lot.rattaches;
    }
    return bilan;
  });

  async function creerLot(tx: Prisma.TransactionClient, imp: { id: string; societeId: string; fournisseurId: string }, ids: string[], familles: Map<string, string>) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(424247)`; // deux créations simultanées ne prennent pas les mêmes codes
    const lignes = await tx.ligneCatalogue.findMany({ where: { importId: imp.id, id: { in: ids }, statut: "PROPOSEE" }, orderBy: [{ gamme: { ordre: "asc" } }, { designation: "asc" }] });
    const existants = new Map(
      (await tx.article.findMany({ where: { societeId: imp.societeId, referenceNormalisee: { in: lignes.map((l) => l.referenceNormalisee) } }, select: { id: true, referenceNormalisee: true } })).map((a) => [a.referenceNormalisee, a.id]),
    );
    const codes = new Map<string, string[]>();
    const bilan = { crees: 0, rattaches: 0 };
    for (const l of lignes) {
      let articleId = existants.get(l.referenceNormalisee);
      const nouveau = !articleId;
      if (!articleId) {
        const familleId = l.familleCode ? (familles.get(l.familleCode) ?? null) : null;
        const prefixe = familleId ? l.familleCode! : "ART";
        let pris = codes.get(prefixe);
        if (!pris) codes.set(prefixe, (pris = (await tx.article.findMany({ where: { societeId: imp.societeId, code: { startsWith: `${prefixe}-` } }, select: { code: true } })).map((a) => a.code)));
        const code = prochainCode(prefixe, pris);
        pris.push(code);
        const a = await tx.article.create({
          data: {
            societeId: imp.societeId, code, familleId,
            designation: l.designation, description: l.description, marque: l.marque,
            referenceFabricant: l.referenceFabricant, referenceNormalisee: l.referenceNormalisee,
            type: l.type, suiviSerie: l.suiviSerie, garantieMois: l.garantieMois, dureeMois: l.dureeMois,
            notes: l.urlSource ? `Page du fournisseur : ${l.urlSource}` : null,
            origine: "IA",
          },
        });
        await journaliser(tx, { utilisateur, action: "creation", objet: "Article", objetId: a.id, apres: a });
        articleId = a.id;
      }
      const dejaLie = !nouveau && (await tx.articleFournisseur.findUnique({ where: { articleId_fournisseurId: { articleId, fournisseurId: imp.fournisseurId } }, select: { id: true } }));
      if (!dejaLie) {
        const lien = await tx.articleFournisseur.create({ data: { articleId, fournisseurId: imp.fournisseurId, referenceFournisseur: l.referenceFournisseur, principal: nouveau } });
        await journaliser(tx, { utilisateur, action: "creation", objet: "ArticleFournisseur", objetId: lien.id, apres: lien });
      }
      await tx.ligneCatalogue.update({ where: { id: l.id }, data: { statut: nouveau ? "CREEE" : "RATTACHEE", articleId } });
      if (nouveau) bilan.crees++;
      else bilan.rattaches++;
    }
    return bilan;
  }

  return lecteur;
}
