import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { calculerEcheance, categorieOperation, empreinteFacture, solde } from "../domain/facturation.js";
import { calculerTotaux, numeroPiece } from "../domain/pieces.js";
import { erreur } from "../stockStore.js";
import { sirenValide } from "../domain/identifiants.js";
import { corpsCreation, presenter } from "./pieces.js";
import { verifierNonExporte } from "./comptabilite.js";

type Creer = (tx: Prisma.TransactionClient, data: z.infer<typeof corpsCreation>, extra?: { origineId?: string }) => Promise<Prisma.PieceVenteGetPayload<{ include: { lignes: true } }> & Record<string, unknown>>;

const montant = z.number().positive().max(100_000_000);
const centimes = (n: number) => Math.round(n * 100);

function lignesDepuis(lignes: Prisma.LignePieceGetPayload<object>[]) {
  return [...lignes]
    .sort((a, b) => a.ordre - b.ordre)
    .map((l) => ({
      type: l.type,
      articleId: l.articleId,
      code: l.code,
      designation: l.designation,
      quantite: Number(l.quantite),
      unite: l.unite,
      prixUnitaireHT: Number(l.prixUnitaireHT),
      remisePct: Number(l.remisePct),
      tauxTva: Number(l.tauxTva),
      ecoParticipationHT: Number(l.ecoParticipationHT),
      prixAchatHT: l.prixAchatHT == null ? null : Number(l.prixAchatHT),
    }));
}

export function routesFacturation(app: FastifyInstance, prisma: PrismaClient, ctx: { creer: Creer; inclure: Prisma.PieceVenteInclude; utilisateur: string }) {
  const { creer, inclure, utilisateur } = ctx;
  const charger = (tx: Prisma.TransactionClient, id: string) => tx.pieceVente.findUniqueOrThrow({ where: { id }, include: inclure }) as unknown as Promise<Prisma.PieceVenteGetPayload<{ include: { lignes: true } }> & Record<string, unknown>>;

  /** Facture une commande : crée la facture en brouillon avec toutes les lignes de la commande. */
  app.post("/api/pieces/:id/facturer", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const f = await prisma.$transaction(async (tx) => {
      const c = await tx.pieceVente.findUnique({ where: { id }, include: { lignes: true, suites: true } });
      if (!c || c.type !== "COMMANDE") throw erreur(404, "Commande introuvable.");
      if (!["EN_COURS", "PREPAREE", "LIVREE"].includes(c.statut)) throw erreur(409, `La commande ${c.numero} ne peut pas être facturée (statut ${c.statut.toLowerCase()}).`);
      const existante = c.suites.find((s) => s.type === "FACTURE" && s.statut !== "ANNULEE");
      if (existante) throw erreur(409, `La commande ${c.numero} est déjà facturée : ${existante.numero}.`);
      return creer(tx, { type: "FACTURE", clientId: c.clientId, objet: c.objet, referenceClient: c.referenceClient, conditionsPaiement: c.conditionsPaiement, notes: c.notes, lignes: lignesDepuis(c.lignes) }, { origineId: id });
    });
    return reply.code(201).send(presenter(f));
  });

  /** Avoir sur une facture validée : toutes les lignes, ou seulement celles choisies (avec la quantité à créditer). */
  app.post("/api/pieces/:id/avoir", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { lignes, motif } = z
      .object({ motif: z.string().max(500).nullish(), lignes: z.array(z.object({ ligneId: z.string().uuid(), quantite: z.number().positive() })).optional() })
      .parse(req.body ?? {});
    const a = await prisma.$transaction(async (tx) => {
      const f = await tx.pieceVente.findUnique({ where: { id }, include: { lignes: true } });
      if (!f || f.type !== "FACTURE") throw erreur(404, "Facture introuvable.");
      if (f.statut !== "VALIDEE") throw erreur(409, "Un avoir ne se fait que sur une facture validée.");
      let source = lignesDepuis(f.lignes);
      if (lignes?.length) {
        const parId = new Map(f.lignes.map((l) => [l.id, l]));
        source = lignes.map((sel) => {
          const l = parId.get(sel.ligneId);
          if (!l) throw erreur(400, "Ligne de facture introuvable.");
          if (sel.quantite > Number(l.quantite)) throw erreur(400, `Ligne « ${l.designation} » : ${sel.quantite} à créditer pour ${Number(l.quantite)} facturé(s).`);
          return { ...lignesDepuis([l])[0]!, quantite: sel.quantite };
        });
      }
      return creer(tx, { type: "AVOIR", clientId: f.clientId, objet: `Avoir sur facture ${f.numero}`, referenceClient: f.referenceClient, notes: motif ?? null, lignes: source }, { origineId: id });
    });
    return reply.code(201).send(presenter(a));
  });

  /**
   * Valide une facture ou un avoir : numéro définitif sans trou, date du jour, échéance, catégorie d'opération,
   * puis empreinte chaînée. La pièce devient inaltérable (verrou en base).
   */
  app.post("/api/pieces/:id/valider", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const p = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424243)`; // une validation à la fois : chaîne d'empreintes linéaire
      const b = await tx.pieceVente.findUnique({ where: { id }, include: { lignes: { include: { article: { select: { type: true } } } } } });
      if (!b || (b.type !== "FACTURE" && b.type !== "AVOIR")) throw erreur(404, "Facture ou avoir introuvable.");
      if (b.statut !== "BROUILLON") throw erreur(409, `${b.numero} n'est pas un brouillon.`);
      const lignesArticles = b.lignes.filter((l) => l.type === "ARTICLE");
      if (!lignesArticles.length) throw erreur(400, "Ajoutez au moins une ligne avant de valider.");
      if (Number(b.totalTTC) <= 0) throw erreur(400, "Le montant doit être positif.");
      const totaux = calculerTotaux(lignesDepuis(b.lignes));
      if (b.type === "AVOIR") {
        if (!b.origineId) throw erreur(400, "Un avoir doit se rattacher à une facture.");
        const f = await tx.pieceVente.findUniqueOrThrow({ where: { id: b.origineId }, include: { suites: { where: { type: "AVOIR", statut: "VALIDEE" }, select: { totalTTC: true } } } });
        const dejaCredite = f.suites.reduce((s, a) => s + centimes(Number(a.totalTTC)), 0);
        if (dejaCredite + centimes(totaux.totalTTC) > centimes(Number(f.totalTTC))) throw erreur(409, `Les avoirs dépasseraient le montant de la facture ${f.numero}.`);
      }
      const date = new Date();
      const [{ valeur }] = await tx.$queryRaw<{ valeur: number }[]>`
        INSERT INTO "Compteur" ("cle", "valeur") VALUES (${`${b.type}-${date.getFullYear()}`}, 1)
        ON CONFLICT ("cle") DO UPDATE SET "valeur" = "Compteur"."valeur" + 1
        RETURNING "valeur"`;
      const numero = numeroPiece(b.type, date.getFullYear(), valeur);
      const precedente = (await tx.pieceVente.findFirst({ where: { type: { in: ["FACTURE", "AVOIR"] }, statut: "VALIDEE" }, orderBy: { dateValidation: "desc" }, select: { empreinte: true } }))?.empreinte ?? null;
      const categorie = categorieOperation(lignesArticles.map((l) => l.article?.type ?? null));
      const dateEcheance = b.type === "FACTURE" ? calculerEcheance(date, b.conditionsPaiement) : null;
      const contenu = {
        type: b.type,
        numero,
        date: date.toISOString(),
        client: { id: b.clientId, nom: b.clientNom, siren: b.clientSiren, tva: b.clientTva },
        lignes: lignesDepuis(b.lignes),
        totalHT: totaux.totalHT,
        totalTVA: totaux.totalTVA,
        totalTTC: totaux.totalTTC,
      };
      await tx.pieceVente.update({
        where: { id },
        data: {
          numero,
          date,
          dateValidation: date,
          dateEcheance,
          categorieOperation: categorie,
          totalHT: totaux.totalHT,
          totalTVA: totaux.totalTVA,
          totalTTC: totaux.totalTTC,
          empreinte: empreinteFacture(contenu, precedente),
          empreintePrecedente: precedente,
          statut: "VALIDEE",
        },
      });
      const p = await charger(tx, id);
      await journaliser(tx, { utilisateur, action: "validation", objet: "PieceVente", objetId: id, apres: p });
      return p;
    });
    return reply.send(presenter(p));
  });

  /** Vérifie la chaîne d'empreintes de toutes les factures et avoirs validés. */
  app.get("/api/facturation/controle", async () => {
    const pieces = await prisma.pieceVente.findMany({ where: { type: { in: ["FACTURE", "AVOIR"] }, statut: "VALIDEE" }, orderBy: { dateValidation: "asc" }, include: { lignes: true } });
    let precedente: string | null = null;
    for (const p of pieces) {
      const contenu = {
        type: p.type,
        numero: p.numero,
        date: p.date.toISOString(),
        client: { id: p.clientId, nom: p.clientNom, siren: p.clientSiren, tva: p.clientTva },
        lignes: lignesDepuis(p.lignes),
        totalHT: Number(p.totalHT),
        totalTVA: Number(p.totalTVA),
        totalTTC: Number(p.totalTTC),
      };
      if (p.empreintePrecedente !== precedente || empreinteFacture(contenu, precedente) !== p.empreinte) return { integre: false, pieces: pieces.length, premiereAnomalie: p.numero };
      precedente = p.empreinte;
    }
    return { integre: true, pieces: pieces.length };
  });

  // ---------- Règlements ----------

  const schemaReglement = z.object({
    sens: z.enum(["ENCAISSEMENT", "REMBOURSEMENT"]),
    mode: z.enum(["VIREMENT", "CHEQUE", "CARTE", "ESPECES", "PRELEVEMENT"]),
    date: z.coerce.date(),
    montant,
    clientId: z.string().uuid(),
    reference: z.string().max(80).nullish(),
    commentaire: z.string().max(500).nullish(),
    affectations: z.array(z.object({ pieceId: z.string().uuid(), montant })).min(1).max(100),
  });

  async function verifierAffectations(tx: Prisma.TransactionClient, clientId: string, type: "FACTURE" | "AVOIR", affectations: { pieceId: string; montant: number }[]) {
    for (const a of affectations) {
      const p = await tx.pieceVente.findUnique({ where: { id: a.pieceId }, include: { affectations: { select: { montant: true } } } });
      if (!p || p.type !== type || p.statut !== "VALIDEE") throw erreur(400, `${type === "FACTURE" ? "Facture" : "Avoir"} validé(e) introuvable.`);
      if (p.clientId !== clientId) throw erreur(400, `${p.numero} appartient à un autre client.`);
      const reste = solde(Number(p.totalTTC), p.affectations.map((x) => Number(x.montant)));
      if (centimes(a.montant) > centimes(reste)) throw erreur(409, `${p.numero} : ${a.montant.toFixed(2)} € affectés pour un reste de ${reste.toFixed(2)} €.`);
    }
  }

  app.get("/api/reglements", async (req) => {
    const { clientId } = z.object({ clientId: z.string().uuid().optional() }).parse(req.query);
    const r = await prisma.reglement.findMany({
      where: clientId ? { clientId } : undefined,
      orderBy: { date: "desc" },
      take: 300,
      include: { client: { select: { code: true, raisonSociale: true } }, affectations: { include: { piece: { select: { id: true, numero: true, type: true } } } } },
    });
    return r.map((x) => ({ ...x, montant: Number(x.montant), affectations: x.affectations.map((a) => ({ ...a, montant: Number(a.montant) })) }));
  });

  /** Encaissement (affecté à des factures) ou remboursement (affecté à des avoirs). */
  app.post("/api/reglements", async (req, reply) => {
    const data = schemaReglement.parse(req.body);
    const somme = data.affectations.reduce((s, a) => s + centimes(a.montant), 0);
    if (somme !== centimes(data.montant)) throw erreur(400, `Le montant (${data.montant.toFixed(2)} €) doit être égal au total affecté (${(somme / 100).toFixed(2)} €).`);
    const r = await prisma.$transaction(async (tx) => {
      await verifierAffectations(tx, data.clientId, data.sens === "ENCAISSEMENT" ? "FACTURE" : "AVOIR", data.affectations);
      const { affectations, ...reste } = data;
      const r = await tx.reglement.create({ data: { ...reste, affectations: { create: affectations } }, include: { affectations: true } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Reglement", objetId: r.id, apres: r });
      return r;
    });
    return reply.code(201).send({ ...r, montant: Number(r.montant) });
  });

  /** Impute un avoir sur une facture du même client (compensation, sans mouvement d'argent). */
  app.post("/api/pieces/:id/imputer", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { factureId, montant: m } = z.object({ factureId: z.string().uuid(), montant }).parse(req.body);
    const r = await prisma.$transaction(async (tx) => {
      const avoir = await tx.pieceVente.findUnique({ where: { id } });
      if (!avoir || avoir.type !== "AVOIR") throw erreur(404, "Avoir introuvable.");
      await verifierAffectations(tx, avoir.clientId, "AVOIR", [{ pieceId: id, montant: m }]);
      await verifierAffectations(tx, avoir.clientId, "FACTURE", [{ pieceId: factureId, montant: m }]);
      const r = await tx.reglement.create({
        data: { sens: "COMPENSATION", mode: "COMPENSATION", date: new Date(), montant: m, clientId: avoir.clientId, reference: avoir.numero, affectations: { create: [{ pieceId: id, montant: m }, { pieceId: factureId, montant: m }] } },
        include: { affectations: true },
      });
      await journaliser(tx, { utilisateur, action: "imputation", objet: "Reglement", objetId: r.id, apres: r });
      return r;
    });
    return reply.code(201).send({ ...r, montant: Number(r.montant) });
  });

  /** Supprime un règlement saisi par erreur (les factures redeviennent dues ; la suppression est journalisée). */
  app.delete("/api/reglements/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await prisma.$transaction(async (tx) => {
      const avant = await tx.reglement.findUnique({ where: { id }, include: { affectations: true } });
      if (!avant) throw erreur(404, "Règlement introuvable.");
      await verifierNonExporte(tx, id);
      await tx.reglement.delete({ where: { id } });
      await journaliser(tx, { utilisateur, action: "suppression", objet: "Reglement", objetId: id, avant });
    });
    return reply.code(204).send();
  });

  // ---------- Société émettrice (en-tête des pièces) ----------

  app.get("/api/societe", async () => prisma.societe.findFirst());

  app.put("/api/societe", async (req) => {
    const data = z
      .object({
        raisonSociale: z.string().min(1).max(200),
        siren: z.string().regex(/^\d{9}$/, "SIREN : 9 chiffres.").refine(sirenValide, "SIREN invalide (clé de contrôle).").nullish(),
        tvaIntracom: z.string().max(20).nullish(),
        adresse: z.string().max(200).nullish(),
        codePostal: z.string().max(10).nullish(),
        ville: z.string().max(100).nullish(),
      })
      .partial()
      .parse(req.body);
    return prisma.$transaction(async (tx) => {
      const avant = await tx.societe.findFirst();
      const s = avant ? await tx.societe.update({ where: { id: avant.id }, data }) : await tx.societe.create({ data: { raisonSociale: data.raisonSociale ?? "Nouvelle société (à renseigner)", ...data } });
      await journaliser(tx, { utilisateur, action: avant ? "modification" : "creation", objet: "Societe", objetId: s.id, avant, apres: s });
      return s;
    });
  });
}
