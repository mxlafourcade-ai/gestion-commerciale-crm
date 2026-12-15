import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { randomUUID } from "node:crypto";
import { calculerTotaux, estFacturation, numeroPiece, pieceModifiable, transitionPermise, type StatutPiece, type TypePiece } from "../domain/pieces.js";
import { etatPaiement, solde } from "../domain/facturation.js";
import { routesFacturation } from "./facturation.js";
import { societeActive } from "../societes.js";

const montant = z.number().min(0).max(100_000_000);

const schemaLigne = z.object({
  type: z.enum(["ARTICLE", "TEXTE"]).default("ARTICLE"),
  articleId: z.string().uuid().nullish(),
  code: z.string().max(30).nullish(),
  designation: z.string().min(1).max(2000),
  quantite: z.number().min(0).max(1_000_000).default(1),
  unite: z.string().max(10).nullish(),
  prixUnitaireHT: montant.default(0),
  remisePct: z.number().min(0).max(100).default(0),
  tauxTva: z.number().refine((t) => [0, 2.1, 5.5, 10, 20].includes(t), "Taux de TVA français attendu : 0, 2,1, 5,5, 10 ou 20 %.").default(20),
  ecoParticipationHT: montant.default(0),
  prixAchatHT: montant.nullish(),
});

// En-tête sans valeurs par défaut : une modification partielle ne doit jamais écraser un champ non envoyé.
const champsEntete = z.object({
  clientId: z.string().uuid(),
  objet: z.string().max(200).nullish(),
  referenceClient: z.string().max(80).nullish(),
  dateValidite: z.coerce.date().nullish(),
  conditionsPaiement: z.string().max(200).nullish(),
  notes: z.string().max(4000).nullish(),
});

export const corpsCreation = champsEntete.extend({ type: z.enum(["DEVIS", "COMMANDE", "FACTURE", "AVOIR"]), adresseLivraison: z.string().max(400).nullish(), lignes: z.array(schemaLigne).max(500).default([]) });
const corpsModification = champsEntete.partial().extend({ adresseLivraison: z.string().max(400).nullish(), lignes: z.array(schemaLigne).max(500).optional() });

type LigneSaisie = z.infer<typeof schemaLigne>;
const DECIMAUX_LIGNE = ["quantite", "prixUnitaireHT", "remisePct", "tauxTva", "ecoParticipationHT", "prixAchatHT", "montantHT"] as const;

function erreur(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

/** Pièce renvoyée avec des nombres, la ventilation de TVA et la marge (lignes avec prix d'achat). */
export function presenter(p: Prisma.PieceVenteGetPayload<{ include: { lignes: true } }> & Record<string, unknown>) {
  const lignes = [...p.lignes]
    .sort((a, b) => a.ordre - b.ordre)
    .map((l) => {
      const r: Record<string, unknown> = { ...l };
      for (const k of DECIMAUX_LIGNE) if (r[k] != null) r[k] = Number(r[k]);
      return r as typeof l & { quantite: number; prixUnitaireHT: number; remisePct: number; tauxTva: number; ecoParticipationHT: number; prixAchatHT: number | null; montantHT: number };
    });
  const totaux = calculerTotaux(lignes);
  let coutAchat = 0;
  let baseMarge = 0;
  for (const l of lignes) {
    if (l.type !== "ARTICLE" || l.prixAchatHT == null) continue;
    coutAchat += l.prixAchatHT * l.quantite;
    baseMarge += l.montantHT - l.ecoParticipationHT * l.quantite;
  }
  const marge = Math.round((baseMarge - coutAchat) * 100) / 100;
  return {
    ...p,
    totalHT: Number(p.totalHT),
    totalTVA: Number(p.totalTVA),
    totalTTC: Number(p.totalTTC),
    lignes,
    ventilationTva: totaux.ventilationTva,
    totalEco: totaux.totalEco,
    ...(Array.isArray(p.affectations)
      ? (() => {
          const montants = (p.affectations as { montant: unknown }[]).map((a) => Number(a.montant));
          return { affectations: (p.affectations as Record<string, unknown>[]).map((a) => ({ ...a, montant: Number(a.montant) })), solde: solde(Number(p.totalTTC), montants), etatPaiement: etatPaiement(Number(p.totalTTC), montants) };
        })()
      : {}),
    marge: { montant: marge, tauxMarque: baseMarge ? Math.round((marge / baseMarge) * 10000) / 100 : null, lignesSansPrixAchat: lignes.filter((l) => l.type === "ARTICLE" && l.prixAchatHT == null).length },
  };
}

/**
 * Incrément atomique du compteur de la société active (numérotation séparée par société) : la ligne du compteur
 * reste verrouillée jusqu'à la fin de la transaction, donc pas de trou ni de doublon.
 */
export async function incrementerCompteur(tx: Prisma.TransactionClient, cle: string) {
  const societeId = societeActive().id;
  const [{ valeur }] = await tx.$queryRaw<{ valeur: number }[]>`
    INSERT INTO "Compteur" ("societeId", "cle", "valeur") VALUES (${societeId}, ${cle}, 1)
    ON CONFLICT ("societeId", "cle") DO UPDATE SET "valeur" = "Compteur"."valeur" + 1
    RETURNING "valeur"`;
  return valeur;
}

async function prochainNumero(tx: Prisma.TransactionClient, type: TypePiece, date: Date) {
  const annee = date.getFullYear();
  return numeroPiece(type, annee, await incrementerCompteur(tx, `${type}-${annee}`));
}

/** Pièce de la société active (null si elle n'existe pas ou appartient à une autre société). */
export function pieceDeLaSociete<T extends Omit<Prisma.PieceVenteFindFirstArgs, "where">>(tx: Prisma.TransactionClient | PrismaClient, id: string, args?: T) {
  return tx.pieceVente.findFirst({ ...(args ?? {}), where: { id, societeId: societeActive().id } } as T & { where: Prisma.PieceVenteWhereInput }) as unknown as Promise<Prisma.PieceVenteGetPayload<T> | null>;
}

/** Client utilisable par la société active : dans son référentiel clients, et pas un fournisseur. */
export async function clientDeLaSociete(tx: Prisma.TransactionClient, clientId: string) {
  const client = await tx.tiers.findFirst({ where: { id: clientId, societeId: societeActive().idClients } });
  if (!client || client.type === "FOURNISSEUR") throw erreur(400, "Client introuvable.");
  return client;
}

/** Prépare les lignes pour l'enregistrement : ordre, prix d'achat repris de l'article, montant HT. */
async function preparerLignes(tx: Prisma.TransactionClient, lignes: LigneSaisie[]) {
  const ids = [...new Set(lignes.map((l) => l.articleId).filter((id): id is string => !!id))];
  const articles = new Map((await tx.article.findMany({ where: { id: { in: ids }, societeId: societeActive().idCatalogue } })).map((a) => [a.id, a]));
  for (const id of ids) if (!articles.has(id)) throw erreur(400, "Article introuvable dans une ligne.");
  const totaux = calculerTotaux(lignes);
  return lignes.map((l, i) => {
    const a = l.articleId ? articles.get(l.articleId) : undefined;
    return {
      ...l,
      ordre: i + 1,
      code: l.code ?? a?.code ?? null,
      unite: l.unite ?? a?.unite ?? null,
      prixAchatHT: l.prixAchatHT !== undefined ? l.prixAchatHT : a?.prixAchatHT != null ? Number(a.prixAchatHT) : null,
      montantHT: totaux.lignes[i]!,
    };
  });
}

const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
export const inclure = { lignes: true, client: { select: { id: true, code: true, raisonSociale: true, emailFacturation: true } }, origine: { select: { id: true, numero: true, type: true } }, suites: { select: { id: true, numero: true, type: true, statut: true } }, affectations: { include: { reglement: { select: { id: true, date: true, sens: true, mode: true, reference: true } } } } } as const;

/** Crée une pièce (devis, commande, facture ou avoir) dans la transaction donnée, avec numéro et journal d'audit. */
export async function creer(tx: Prisma.TransactionClient, data: z.infer<typeof corpsCreation>, extra: { statut?: StatutPiece; origineId?: string; date?: Date } = {}) {
  const client = await clientDeLaSociete(tx, data.clientId);
  const date = extra.date ?? new Date();
  const lignes = await preparerLignes(tx, data.lignes);
  const totaux = calculerTotaux(lignes);
  const { lignes: _l, ...entete } = data;
  const p = await tx.pieceVente.create({
    data: {
      ...entete,
      societeId: societeActive().id,
      statut: extra.statut ?? (data.type === "COMMANDE" ? "EN_COURS" : "BROUILLON"),
      // Une facture ou un avoir reçoit son numéro définitif à la validation : en brouillon, numéro provisoire.
      numero: estFacturation(data.type) ? `PROV-${randomUUID().slice(0, 8).toUpperCase()}` : await prochainNumero(tx, data.type, date),
      adresseLivraison: data.adresseLivraison !== undefined ? data.adresseLivraison : (estFacturation(data.type) ? [client.adresse, [client.codePostal, client.ville].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null : null),
      date,
      dateValidite: data.type === "DEVIS" ? (data.dateValidite ?? new Date(date.getTime() + 30 * 86400_000)) : null,
      conditionsPaiement: data.conditionsPaiement ?? client.conditionsPaiement,
      clientNom: client.raisonSociale,
      clientAdresse: client.adresse,
      clientCodePostal: client.codePostal,
      clientVille: client.ville,
      clientSiren: client.siren,
      clientTva: client.tvaIntracom,
      origineId: extra.origineId,
      totalHT: totaux.totalHT,
      totalTVA: totaux.totalTVA,
      totalTTC: totaux.totalTTC,
      lignes: { create: lignes },
    },
    include: inclure,
  });
  await journaliser(tx, { utilisateur, action: "creation", objet: "PieceVente", objetId: p.id, apres: p });
  return p;
}

export function routesPieces(app: FastifyInstance, prisma: PrismaClient) {

  app.get("/api/pieces", async (req) => {
    const { type, statut, q, clientId, impayees } = z
      .object({ type: z.enum(["DEVIS", "COMMANDE", "FACTURE", "AVOIR"]).optional(), statut: z.string().optional(), q: z.string().optional(), clientId: z.string().uuid().optional(), impayees: z.enum(["oui"]).optional() })
      .parse(req.query);
    const pieces = await prisma.pieceVente.findMany({
      where: {
        societeId: societeActive().id,
        ...(type ? { type } : {}),
        ...(statut ? { statut: statut as StatutPiece } : {}),
        ...(clientId ? { clientId } : {}),
        ...(q ? { OR: [{ numero: { contains: q, mode: "insensitive" } }, { clientNom: { contains: q, mode: "insensitive" } }, { objet: { contains: q, mode: "insensitive" } }, { referenceClient: { contains: q, mode: "insensitive" } }] } : {}),
      },
      orderBy: { numero: "desc" },
      take: 300,
      select: { id: true, type: true, numero: true, statut: true, date: true, dateValidite: true, dateEcheance: true, clientId: true, clientNom: true, objet: true, totalHT: true, totalTTC: true, affectations: { select: { montant: true } } },
    });
    const liste = pieces.map(({ affectations, ...p }) => {
      const montants = affectations.map((a) => Number(a.montant));
      const facturation = estFacturation(p.type) && p.statut === "VALIDEE";
      return { ...p, totalHT: Number(p.totalHT), totalTTC: Number(p.totalTTC), ...(facturation ? { solde: solde(Number(p.totalTTC), montants), etatPaiement: etatPaiement(Number(p.totalTTC), montants) } : {}) };
    });
    return impayees ? liste.filter((p) => p.solde !== undefined && p.solde > 0) : liste;
  });

  app.get("/api/pieces/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const p = await pieceDeLaSociete(prisma, id, { include: inclure });
    if (!p) return reply.code(404).send({ message: "Pièce introuvable." });
    const societe = await prisma.societe.findUnique({ where: { id: societeActive().id } }); // émetteur : la société active
    return { ...presenter(p), emetteur: societe };
  });

  app.post("/api/pieces", async (req, reply) => {
    const data = corpsCreation.parse(req.body);
    const p = await prisma.$transaction((tx) => creer(tx, data));
    return reply.code(201).send(presenter(p));
  });

  app.put("/api/pieces/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const data = corpsModification.parse(req.body);
    const p = await prisma.$transaction(async (tx) => {
      const avant = await pieceDeLaSociete(tx, id, { include: { lignes: true } });
      if (!avant) throw erreur(404, "Pièce introuvable.");
      if (!pieceModifiable(avant.statut)) throw erreur(409, `La pièce ${avant.numero} ne peut plus être modifiée (statut ${avant.statut.toLowerCase()}).`);
      if (await tx.ordrePreparation.count({ where: { commandeId: id, statut: { not: "ANNULEE" } } }))
        throw erreur(409, `La commande ${avant.numero} a un ordre de préparation : annulez-le avant de la modifier.`);
      const { lignes, clientId, ...entete } = data;
      const maj: Prisma.PieceVenteUpdateInput = { ...entete };
      if (clientId && clientId !== avant.clientId) {
        const client = await clientDeLaSociete(tx, clientId);
        Object.assign(maj, { client: { connect: { id: clientId } }, clientNom: client.raisonSociale, clientAdresse: client.adresse, clientCodePostal: client.codePostal, clientVille: client.ville, clientSiren: client.siren, clientTva: client.tvaIntracom });
      }
      if (lignes) {
        const preparees = await preparerLignes(tx, lignes);
        const totaux = calculerTotaux(preparees);
        await tx.lignePiece.deleteMany({ where: { pieceId: id } });
        Object.assign(maj, { lignes: { create: preparees }, totalHT: totaux.totalHT, totalTVA: totaux.totalTVA, totalTTC: totaux.totalTTC });
      }
      const p = await tx.pieceVente.update({ where: { id }, data: maj, include: inclure });
      await journaliser(tx, { utilisateur, action: "modification", objet: "PieceVente", objetId: id, avant, apres: p });
      return p;
    });
    return reply.send(presenter(p));
  });

  app.post("/api/pieces/:id/statut", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { statut } = z.object({ statut: z.enum(["BROUILLON", "ENVOYE", "REFUSE", "EN_COURS", "PREPAREE", "LIVREE", "ANNULEE"]) }).parse(req.body);
    const p = await prisma.$transaction(async (tx) => {
      const avant = await pieceDeLaSociete(tx, id);
      if (!avant) throw erreur(404, "Pièce introuvable.");
      if (!transitionPermise(avant.statut, statut, avant.type)) throw erreur(409, `Passage de « ${avant.statut.toLowerCase()} » à « ${statut.toLowerCase()} » impossible pour ${avant.numero}.`);
      if (statut === "ANNULEE" && (await tx.ordrePreparation.count({ where: { commandeId: id, statut: { not: "ANNULEE" } } })))
        throw erreur(409, `La commande ${avant.numero} a déjà un ordre de préparation : annulez-le d'abord (ou faites un retour client si le matériel est sorti).`);
      if (statut === "PREPAREE") {
        const lignesStock = await tx.lignePiece.findMany({
          where: { pieceId: id, type: "ARTICLE", article: { type: "STOCKE" } },
          select: { quantite: true, lignesPreparation: { where: { preparation: { statut: "VALIDEE" } }, select: { quantitePreparee: true } } },
        });
        const reste = lignesStock.some((l) => Number(l.quantite) > l.lignesPreparation.reduce((s, p) => s + Number(p.quantitePreparee), 0) + 1e-9);
        if (reste) throw erreur(409, `La commande ${avant.numero} contient des articles stockés non préparés : passez par un ordre de préparation.`);
      }
      const p = await tx.pieceVente.update({ where: { id }, data: { statut }, include: inclure });
      await journaliser(tx, { utilisateur, action: `statut:${statut}`, objet: "PieceVente", objetId: id, avant: { statut: avant.statut }, apres: { statut } });
      return p;
    });
    return reply.send(presenter(p));
  });

  /** Transforme un devis en commande : la commande reprend toutes les lignes et le devis passe en « accepté ». */
  app.post("/api/pieces/:id/transformer", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { referenceClient } = z.object({ referenceClient: z.string().max(80).nullish() }).parse(req.body ?? {});
    const commande = await prisma.$transaction(async (tx) => {
      const devis = await pieceDeLaSociete(tx, id, { include: { lignes: { orderBy: { ordre: "asc" } } } });
      if (!devis || devis.type !== "DEVIS") throw erreur(404, "Devis introuvable.");
      if (!transitionPermise(devis.statut, "ACCEPTE") && devis.statut !== "BROUILLON") throw erreur(409, `Le devis ${devis.numero} ne peut pas être transformé (statut ${devis.statut.toLowerCase()}).`);
      await tx.pieceVente.update({ where: { id }, data: { statut: "ACCEPTE" } });
      await journaliser(tx, { utilisateur, action: "statut:ACCEPTE", objet: "PieceVente", objetId: id, avant: { statut: devis.statut }, apres: { statut: "ACCEPTE" } });
      return creer(
        tx,
        {
          type: "COMMANDE",
          clientId: devis.clientId,
          objet: devis.objet,
          referenceClient: referenceClient ?? devis.referenceClient,
          conditionsPaiement: devis.conditionsPaiement,
          notes: devis.notes,
          lignes: devis.lignes.map((l) => ({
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
          })),
        },
        { origineId: id },
      );
    });
    return reply.code(201).send(presenter(commande));
  });

  routesFacturation(app, prisma, { creer, inclure, utilisateur });
}
