// Export comptable : paramétrage, aperçu des écritures, lots exportés (FEC et Sage 100).
import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { utilisateurCourant } from "../auth/contexte.js";
import { erreur } from "../stockStore.js";
import { parametresSociete, societeActive } from "../societes.js";
import { incrementerCompteur } from "./pieces.js";
import {
  AnomalieComptable, ecrituresPiece, ecrituresReglement, encoderWindows, fichierFEC, fichierSage, jourParis, totalDebit,
  type Ecriture, type Parametres,
} from "../domain/comptabilite.js";

type Tx = Prisma.TransactionClient | PrismaClient;

const compte = z.string().trim().regex(/^[0-9A-Z]{3,13}$/, "Un compte comporte de 3 à 13 chiffres ou lettres majuscules.");
const journal = z.string().trim().regex(/^[0-9A-Z]{1,6}$/, "Un code journal comporte de 1 à 6 chiffres ou lettres majuscules.");
// Modification partielle : aucun champ par défaut (règle du dépôt).
const schemaParametres = z.object({
  journalVentes: journal.optional(),
  libelleJournalVentes: z.string().trim().min(1).max(35).optional(),
  compteCollectifClients: compte.optional(),
  comptesVente: z.record(z.enum(["STOCKE", "SERVICE", "GARANTIE", "LICENCE", "ABONNEMENT", "FORFAIT", "LIBRE"]), compte).optional(),
  compteEcoParticipation: compte.optional(),
  comptesTva: z.record(z.string().regex(/^\d{1,2}(\.\d{1,2})?$/), compte).optional(),
  tresorerie: z.record(z.enum(["VIREMENT", "CHEQUE", "CARTE", "ESPECES", "PRELEVEMENT"]), z.object({ journal, libelleJournal: z.string().trim().min(1).max(35), compte })).optional(),
});

const periode = z.object({
  du: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date au format AAAA-MM-JJ."),
  au: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date au format AAAA-MM-JJ."),
});

/** Bornes de la période en heure de Paris : du 1er à 0 h au dernier jour à 24 h (marge d'un jour, filtrée ensuite). */
function bornes(du: string, au: string) {
  if (du > au) throw erreur(400, "La date de début doit précéder la date de fin.");
  const debut = new Date(`${du}T00:00:00Z`);
  const fin = new Date(`${au}T00:00:00Z`);
  const dansPeriode = (d: Date) => { const x = jourParis(d); const j = `${x.a}-${x.m}-${x.j}`; return j >= du && j <= au; };
  return { large: { gte: new Date(debut.getTime() - 86400_000), lt: new Date(fin.getTime() + 2 * 86400_000) }, dansPeriode };
}

/** Paramétrage comptable de la société active (créé avec les valeurs par défaut s'il manque). */
export async function lireParametres(tx: Tx): Promise<Parametres> {
  return (await parametresSociete(tx, societeActive().id)) as unknown as Parametres;
}

/** Factures, avoirs validés et règlements de la période, pas encore exportés (ou ceux d'un lot donné). */
async function charger(tx: Tx, filtre: { du: string; au: string } | { exportId: string }) {
  const p = await lireParametres(tx);
  let wherePiece: Prisma.PieceVenteWhereInput;
  let whereReglement: Prisma.ReglementWhereInput;
  let garder = (_d: Date) => true;
  const societeId = societeActive().id; // comptabilité propre à chaque société
  if ("exportId" in filtre) {
    wherePiece = { societeId, export: { exportId: filtre.exportId } };
    whereReglement = { societeId, export: { exportId: filtre.exportId } };
  } else {
    const b = bornes(filtre.du, filtre.au);
    garder = b.dansPeriode;
    wherePiece = { societeId, type: { in: ["FACTURE", "AVOIR"] }, statut: "VALIDEE", date: b.large, export: null };
    whereReglement = { societeId, date: b.large, export: null, sens: { not: "COMPENSATION" } };
  }
  const pieces = (await tx.pieceVente.findMany({
    where: wherePiece,
    orderBy: [{ date: "asc" }, { numero: "asc" }],
    include: { client: { select: { code: true, compteComptable: true } }, lignes: { orderBy: { ordre: "asc" }, include: { article: { select: { type: true, famille: { select: { compteVente: true } } } } } } },
  })).filter((x) => garder(x.date));
  const reglements = (await tx.reglement.findMany({
    where: whereReglement,
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    include: { client: { select: { code: true, raisonSociale: true, compteComptable: true } }, affectations: { include: { piece: { select: { numero: true } } } } },
  })).filter((x) => garder(x.date));

  const ecritures: Ecriture[] = [];
  const anomalies: string[] = [];
  for (const f of pieces) {
    try {
      ecritures.push(...ecrituresPiece({
        type: f.type as "FACTURE" | "AVOIR",
        numero: f.numero,
        date: f.date,
        dateEcheance: f.dateEcheance,
        clientNom: f.clientNom,
        compteTiers: compteTiers(f.client),
        lignes: f.lignes.map((l) => ({
          type: l.type,
          quantite: Number(l.quantite),
          prixUnitaireHT: Number(l.prixUnitaireHT),
          remisePct: Number(l.remisePct),
          tauxTva: Number(l.tauxTva),
          ecoParticipationHT: Number(l.ecoParticipationHT),
          typeArticle: l.article?.type ?? null,
          compteFamille: l.article?.famille?.compteVente ?? null,
        })),
      }, p));
    } catch (e) {
      if (e instanceof AnomalieComptable) anomalies.push(e.message); else throw e;
    }
  }
  for (const r of reglements) {
    try {
      ecritures.push(...ecrituresReglement({
        id: r.id, sens: r.sens, mode: r.mode, date: r.date, montant: Number(r.montant), reference: r.reference,
        clientNom: r.client.raisonSociale, compteTiers: compteTiers(r.client),
        pieces: r.affectations.map((a) => a.piece.numero),
      }, p));
    } catch (e) {
      if (e instanceof AnomalieComptable) anomalies.push(e.message); else throw e;
    }
  }
  return { pieces, reglements, ecritures, anomalies };
}

/** Compte tiers Sage : celui saisi sur la fiche, sinon le code client en majuscules sans caractères spéciaux. */
const compteTiers = (c: { code: string; compteComptable: string | null }) => c.compteComptable || c.code.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 17);

const presenterEcriture = (e: Ecriture) => ({ ...e, debit: Number(e.debit) / 100, credit: Number(e.credit) / 100 });

export function routesComptabilite(app: FastifyInstance, prisma: PrismaClient) {
  const utilisateur = "systeme"; // remplacé par l'utilisateur connecté dans le journal d'audit
  app.get("/api/comptabilite/parametres", async () => lireParametres(prisma));

  app.put("/api/comptabilite/parametres", async (req) => {
    const data = schemaParametres.parse(req.body);
    return prisma.$transaction(async (tx) => {
      const avant = await parametresSociete(tx, societeActive().id);
      const apres = await tx.parametresComptables.update({ where: { id: avant.id }, data: data as Prisma.ParametresComptablesUpdateInput });
      await journaliser(tx, { utilisateur, action: "modification", objet: "ParametresComptables", objetId: avant.id, avant, apres });
      return apres;
    });
  });

  /** Aperçu de ce que contiendra le prochain export, sans rien enregistrer. */
  app.get("/api/comptabilite/apercu", async (req) => {
    const q = periode.parse(req.query);
    const { pieces, reglements, ecritures, anomalies } = await charger(prisma, q);
    return {
      nbPieces: pieces.length,
      nbReglements: reglements.length,
      nbCompensationsIgnorees: 0,
      totalDebit: Number(totalDebit(ecritures)) / 100,
      anomalies,
      ecritures: ecritures.map(presenterEcriture),
    };
  });

  /** Crée un lot : les pièces et règlements qu'il contient ne seront plus proposés aux exports suivants. */
  app.post("/api/comptabilite/exports", async (req, reply) => {
    const q = periode.parse(req.body);
    const lot = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424244)`; // un seul export à la fois
      const { pieces, reglements, ecritures, anomalies } = await charger(tx, q);
      if (anomalies.length) throw erreur(409, `Export impossible : ${anomalies.join(" ")}`);
      if (!pieces.length && !reglements.length) throw erreur(409, "Rien à exporter sur cette période : tout a déjà été transmis.");
      const annee = new Date().getFullYear();
      const valeur = await incrementerCompteur(tx, `EXPORT-${annee}`);
      const lot = await tx.exportComptable.create({
        data: {
          societeId: societeActive().id,
          numero: `EXP-${annee}-${String(valeur).padStart(5, "0")}`,
          du: new Date(`${q.du}T00:00:00Z`),
          au: new Date(`${q.au}T00:00:00Z`),
          utilisateur: utilisateurCourant()?.identifiant ?? utilisateur,
          nbEcritures: ecritures.length,
          totalDebit: Number(totalDebit(ecritures)) / 100,
          elements: { create: [...pieces.map((p) => ({ pieceId: p.id })), ...reglements.map((r) => ({ reglementId: r.id }))] },
        },
      });
      await journaliser(tx, { utilisateur, action: "export", objet: "ExportComptable", objetId: lot.id, apres: { ...lot, pieces: pieces.map((p) => p.numero), reglements: reglements.map((r) => r.id) } });
      return lot;
    });
    return reply.code(201).send({ ...lot, totalDebit: Number(lot.totalDebit) });
  });

  app.get("/api/comptabilite/exports", async () => {
    const lots = await prisma.exportComptable.findMany({ where: { societeId: societeActive().id }, orderBy: { createdAt: "desc" }, take: 200, include: { _count: { select: { elements: true } } } });
    return lots.map((l) => ({ ...l, totalDebit: Number(l.totalDebit) }));
  });

  /** Fichier d'un lot (format fec ou sage). Le contenu est recalculé à l'identique : les pièces validées sont inaltérables. */
  app.get("/api/comptabilite/exports/:id/fichier", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { format } = z.object({ format: z.enum(["fec", "sage"]) }).parse(req.query);
    const lot = await prisma.exportComptable.findFirst({ where: { id, societeId: societeActive().id } });
    if (!lot) throw erreur(404, "Export introuvable.");
    const { ecritures } = await charger(prisma, { exportId: id });
    const societe = await prisma.societe.findUnique({ where: { id: societeActive().id }, select: { siren: true } }); // SIREN de la société active
    const fin = jourParis(lot.au);
    const nom = format === "fec"
      ? `${societe?.siren ?? ""}FEC${fin.a}${fin.m}${fin.j}.txt`
      : `${lot.numero}-sage.txt`;
    const texte = format === "fec" ? fichierFEC(ecritures, lot.createdAt) : fichierSage(ecritures);
    return reply
      .header("Content-Type", "text/plain; charset=ISO-8859-1")
      .header("Content-Disposition", `attachment; filename="${nom}"`)
      .send(encoderWindows(texte));
  });
}

/** Un règlement déjà transmis à la comptabilité ne se supprime plus (contre-passation à faire en comptabilité). */
export async function verifierNonExporte(tx: Tx, reglementId: string) {
  const e = await tx.elementExport.findUnique({ where: { reglementId }, include: { export: { select: { numero: true } } } });
  if (e) throw erreur(409, `Ce règlement a déjà été transmis à la comptabilité (${e.export.numero}) : il ne peut plus être supprimé.`);
}
