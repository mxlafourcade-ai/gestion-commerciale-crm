import type { FastifyInstance } from "fastify";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { societeActive } from "../societes.js";
import { calculerPrix } from "../domain/prix.js";
import { chercherDoublons, codeBarresValide, normaliserReference, prochainCode } from "../domain/articles.js";
import { IANonConfiguree, IAIndisponible, TYPES_ARTICLE, type FournisseurIA } from "../ia/propositionArticle.js";

const montant = z.number().min(0).max(10_000_000);

// Schéma sans valeurs par défaut : une modification partielle ne doit jamais écraser un champ non envoyé.
const champsArticle = z.object({
  code: z.string().min(1).max(30),
  designation: z.string().min(1).max(200),
  description: z.string().max(4000).nullish(),
  familleId: z.string().uuid().nullish(),
  type: z.enum(TYPES_ARTICLE),
  marque: z.string().max(80).nullish(),
  referenceFabricant: z.string().max(80).nullish(),
  codeBarres: z.string().max(14).nullish(),
  unite: z.string().min(1).max(10),
  prixAchatHT: montant.nullish(),
  prixVenteHT: montant.nullish(),
  tauxTva: z.number().refine((t) => [0, 2.1, 5.5, 10, 20].includes(t), "Taux de TVA français attendu : 0, 2,1, 5,5, 10 ou 20 %."),
  ecoParticipationHT: montant,
  suiviSerie: z.boolean(),
  garantieMois: z.number().int().min(0).max(240).nullish(),
  dureeMois: z.number().int().min(0).max(240).nullish(),
  actif: z.boolean(),
  notes: z.string().max(4000).nullish(),
  origine: z.enum(["MANUELLE", "IA"]),
});

const corpsCreation = champsArticle.extend({
  code: champsArticle.shape.code.optional(), // attribué automatiquement si absent
  type: champsArticle.shape.type.default("STOCKE"),
  unite: z.string().min(1).max(10).default("U"),
  tauxTva: champsArticle.shape.tauxTva.default(20),
  ecoParticipationHT: montant.default(0),
  suiviSerie: z.boolean().default(false),
  actif: z.boolean().default(true),
  origine: z.enum(["MANUELLE", "IA"]).default("MANUELLE"),
});

const DECIMAUX = ["prixAchatHT", "prixVenteHT", "tauxTva", "ecoParticipationHT"] as const;

/** Montants Decimal renvoyés en nombres, avec les prix calculés (TTC, marge, coefficient). */
function presenter<T extends Record<string, unknown>>(a: T) {
  const r: Record<string, unknown> = { ...a };
  for (const k of DECIMAUX) if (r[k] != null) r[k] = Number(r[k] as Prisma.Decimal);
  if (Array.isArray(r.fournisseurs)) {
    r.fournisseurs = (r.fournisseurs as Record<string, unknown>[]).map((f) => ({ ...f, prixAchatHT: f.prixAchatHT == null ? null : Number(f.prixAchatHT) }));
  }
  return {
    ...r,
    calcul: calculerPrix({
      prixAchatHT: r.prixAchatHT as number | null,
      prixVenteHT: r.prixVenteHT as number | null,
      tauxTva: r.tauxTva as number,
      ecoParticipationHT: r.ecoParticipationHT as number,
    }),
  };
}

function verifierCodeBarres(code: string | null | undefined) {
  if (code && !codeBarresValide(code)) throw Object.assign(new Error(`Code-barres invalide : ${code}.`), { statusCode: 400 });
}

export function routesArticles(app: FastifyInstance, prisma: PrismaClient, ia: FournisseurIA) {
  const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)

  // Catalogue de la société active : le sien, ou celui qu'elle emprunte.
  const catalogue = () => societeActive().idCatalogue;

  app.get("/api/familles", async () => prisma.famille.findMany({ where: { societeId: catalogue() }, orderBy: { libelle: "asc" }, include: { _count: { select: { articles: true } } } }));

  app.post("/api/familles", async (req, reply) => {
    const data = z.object({ code: z.string().min(1).max(10).transform((c) => c.toUpperCase()), libelle: z.string().min(1).max(100) }).parse(req.body);
    const f = await prisma.$transaction(async (tx) => {
      const f = await tx.famille.create({ data: { ...data, societeId: catalogue() } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Famille", objetId: f.id, apres: f });
      return f;
    });
    return reply.code(201).send(f);
  });

  /** Modifie une famille (libellé, compte de vente propre, activation). Pas de valeur par défaut : modification partielle. */
  app.put("/api/familles/:id", async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const data = z.object({
      libelle: z.string().min(1).max(100).optional(),
      actif: z.boolean().optional(),
      compteVente: z.string().trim().regex(/^[0-9A-Z]{3,13}$/, "Un compte comporte de 3 à 13 chiffres ou lettres majuscules.").nullable().optional(),
    }).parse(req.body);
    return prisma.$transaction(async (tx) => {
      const avant = await tx.famille.findFirst({ where: { id, societeId: catalogue() } });
      if (!avant) throw Object.assign(new Error("Famille introuvable."), { statusCode: 404 });
      const f = await tx.famille.update({ where: { id }, data });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Famille", objetId: id, avant, apres: f });
      return f;
    });
  });

  app.get("/api/fournisseurs", async () =>
    prisma.tiers.findMany({ where: { type: "FOURNISSEUR", societeId: societeActive().idClients }, orderBy: { raisonSociale: "asc" }, select: { id: true, code: true, raisonSociale: true } }),
  );

  app.get("/api/articles", async (req) => {
    const { q, familleId, inactifs } = z.object({ q: z.string().optional(), familleId: z.string().uuid().optional(), inactifs: z.enum(["oui", "non"]).optional() }).parse(req.query);
    const ref = normaliserReference(q);
    const articles = await prisma.article.findMany({
      where: {
        societeId: catalogue(),
        ...(familleId ? { familleId } : {}),
        ...(inactifs === "oui" ? {} : { actif: true }),
        ...(q
          ? {
              OR: [
                { designation: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
                { marque: { contains: q, mode: "insensitive" } },
                ...(ref ? [{ referenceNormalisee: { contains: ref } }] : []),
                { codeBarres: q.trim() },
              ],
            }
          : {}),
      },
      include: { famille: { select: { code: true, libelle: true } } },
      orderBy: { designation: "asc" },
      take: 300,
    });
    return articles.map(presenter);
  });

  app.get("/api/articles/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    // Fournisseurs : seuls ceux du référentiel clients de la société active sont montrés.
    const a = await prisma.article.findFirst({
      where: { id, societeId: catalogue() },
      include: { famille: true, fournisseurs: { where: { fournisseur: { societeId: societeActive().idClients } }, include: { fournisseur: { select: { id: true, code: true, raisonSociale: true } } } } },
    });
    return a ? presenter(a) : reply.code(404).send({ message: "Article introuvable." });
  });

  /** La famille choisie doit appartenir au catalogue de la société active. */
  async function verifierFamille(tx: Prisma.TransactionClient, familleId: string | null | undefined) {
    if (familleId && !(await tx.famille.findFirst({ where: { id: familleId, societeId: catalogue() }, select: { id: true } }))) {
      throw Object.assign(new Error("Famille introuvable."), { statusCode: 400 });
    }
  }

  /** Articles existants qui ressemblent à la fiche (avant création). */
  async function doublons(fiche: { referenceFabricant?: string | null; codeBarres?: string | null; designation?: string | null }, sauf?: string) {
    const existants = await prisma.article.findMany({
      where: { societeId: catalogue(), ...(sauf ? { id: { not: sauf } } : {}) },
      select: { id: true, code: true, designation: true, referenceNormalisee: true, codeBarres: true },
    });
    return chercherDoublons(fiche, existants);
  }

  app.post("/api/articles/doublons", async (req) => {
    const f = z.object({ referenceFabricant: z.string().nullish(), codeBarres: z.string().nullish(), designation: z.string().nullish() }).parse(req.body);
    return doublons(f);
  });

  app.post("/api/articles", async (req, reply) => {
    const data = corpsCreation.parse(req.body);
    verifierCodeBarres(data.codeBarres);
    const cree = await prisma.$transaction(async (tx) => {
      let code = data.code;
      if (!code) {
        const famille = data.familleId ? await tx.famille.findFirst({ where: { id: data.familleId, societeId: catalogue() } }) : null;
        const prefixe = famille?.code ?? "ART";
        const existants = await tx.article.findMany({ where: { societeId: catalogue(), code: { startsWith: `${prefixe}-` } }, select: { code: true } });
        code = prochainCode(prefixe, existants.map((e) => e.code));
      }
      await verifierFamille(tx, data.familleId);
      const a = await tx.article.create({ data: { ...data, societeId: catalogue(), code, referenceNormalisee: normaliserReference(data.referenceFabricant), codeBarres: data.codeBarres || null } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Article", objetId: a.id, apres: a });
      return a;
    });
    return reply.code(201).send(presenter(cree));
  });

  app.put("/api/articles/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const data = champsArticle.partial().parse(req.body);
    verifierCodeBarres(data.codeBarres);
    const avant = await prisma.article.findFirst({ where: { id, societeId: catalogue() } });
    if (!avant) return reply.code(404).send({ message: "Article introuvable." });
    const a = await prisma.$transaction(async (tx) => {
      await verifierFamille(tx, data.familleId);
      const a = await tx.article.update({
        where: { id },
        data: { ...data, ...(data.referenceFabricant !== undefined ? { referenceNormalisee: normaliserReference(data.referenceFabricant) } : {}) },
      });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Article", objetId: id, avant, apres: a });
      return a;
    });
    return presenter(a);
  });

  app.post("/api/articles/:id/fournisseurs", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const data = z
      .object({ fournisseurId: z.string().uuid(), referenceFournisseur: z.string().max(80).nullish(), prixAchatHT: montant.nullish(), delaiJours: z.number().int().min(0).max(365).nullish(), principal: z.boolean().default(false) })
      .parse(req.body);
    if (!(await prisma.article.findFirst({ where: { id, societeId: catalogue() }, select: { id: true } }))) return reply.code(404).send({ message: "Article introuvable." });
    const fournisseur = await prisma.tiers.findFirst({ where: { id: data.fournisseurId, societeId: societeActive().idClients } });
    if (!fournisseur || fournisseur.type !== "FOURNISSEUR") return reply.code(400).send({ message: "Ce tiers n'est pas un fournisseur." });
    const lien = await prisma.$transaction(async (tx) => {
      if (data.principal) await tx.articleFournisseur.updateMany({ where: { articleId: id }, data: { principal: false } });
      const l = await tx.articleFournisseur.create({ data: { ...data, articleId: id } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "ArticleFournisseur", objetId: l.id, apres: l });
      return l;
    });
    return reply.code(201).send(lien);
  });

  /** L'IA propose une fiche à partir d'une référence ou d'une ligne de document. Rien n'est enregistré ici. */
  app.post("/api/articles/proposition", async (req, reply) => {
    const { texte } = z.object({ texte: z.string().trim().min(2, "Saisissez une référence ou collez une ligne de document.").max(4000) }).parse(req.body);
    const familles = await prisma.famille.findMany({ where: { actif: true, societeId: catalogue() }, select: { id: true, code: true, libelle: true } });
    let proposition;
    try {
      proposition = await ia.proposer({ texte, familles });
    } catch (e) {
      if (e instanceof IANonConfiguree) return reply.code(503).send({ message: e.message });
      if (e instanceof IAIndisponible) return reply.code(502).send({ message: e.message });
      throw e;
    }
    const famille = familles.find((f) => f.code === proposition.familleCode) ?? null;
    const codeBarres = proposition.codeBarres && codeBarresValide(proposition.codeBarres) ? proposition.codeBarres : null;
    const aVerifier = [...proposition.aVerifier];
    if (proposition.codeBarres && !codeBarres) aVerifier.push(`Code-barres proposé invalide (${proposition.codeBarres}), retiré.`);
    if (proposition.familleCode && !famille) aVerifier.push(`Famille « ${proposition.familleCode} » inconnue : choisissez-la.`);
    aVerifier.push("Prix de vente à fixer : l'IA ne propose jamais de prix de vente.");
    return {
      fiche: {
        designation: proposition.designation,
        description: proposition.description,
        marque: proposition.marque,
        referenceFabricant: proposition.referenceFabricant,
        codeBarres,
        familleId: famille?.id ?? null,
        type: proposition.type,
        unite: proposition.unite || "U",
        suiviSerie: proposition.suiviSerie,
        garantieMois: proposition.garantieMois,
        dureeMois: proposition.dureeMois,
        prixAchatHT: proposition.prixAchatHT,
        prixVenteHT: null,
        tauxTva: 20,
        ecoParticipationHT: proposition.ecoParticipationHT ?? 0,
        origine: "IA" as const,
      },
      confiance: proposition.confiance,
      aVerifier,
      doublons: await doublons(proposition),
    };
  });
}
