// Écritures de stock partagées (réception, sorties, préparation) : toujours dans la transaction de l'appelant.
import { randomUUID } from "node:crypto";
import type { MotifMouvement, Prisma } from "@prisma/client";
import { arrondiQuantite, finGarantie, verifierSeries } from "./domain/stock.js";
import { contexte } from "./auth/contexte.js";

export function erreur(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

/** Verrou par article pour éviter que deux sorties simultanées passent le stock en négatif. */
export async function verrouillerArticle(tx: Prisma.TransactionClient, articleId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${articleId}))`;
}

export async function quantiteEnStock(tx: Prisma.TransactionClient, articleId: string, depotId: string): Promise<number> {
  const r = await tx.mouvementStock.aggregate({ where: { articleId, depotId }, _sum: { quantite: true } });
  return arrondiQuantite(Number(r._sum.quantite ?? 0));
}

/** Société active (si la requête en a une) : les opérations restent dans son catalogue et son stock. */
const societe = () => contexte.getStore()?.societe ?? null;

/** Dépôt du stock de la société active (le sien, ou celui qu'elle emprunte) ; sinon « Dépôt introuvable ». */
export async function depotDuStock(tx: Prisma.TransactionClient, depotId: string) {
  const s = societe();
  const d = await tx.depot.findFirst({ where: { id: depotId, ...(s ? { societeId: s.idStock } : {}) } });
  if (!d) throw erreur(400, "Dépôt introuvable.");
  return d;
}

export async function articleStocke(tx: Prisma.TransactionClient, articleId: string) {
  const s = societe();
  const a = await tx.article.findFirst({ where: { id: articleId, ...(s ? { societeId: s.idCatalogue } : {}) } });
  if (!a) throw erreur(400, "Article introuvable.");
  if (a.type !== "STOCKE") throw erreur(400, `${a.code} (${a.designation}) n'est pas un article stocké.`);
  return a;
}

interface Commun {
  depotId: string;
  motif: MotifMouvement;
  utilisateur: string;
  reference?: string | null;
  commentaire?: string | null;
  fournisseurId?: string | null;
  pieceId?: string | null;
  preparationId?: string | null;
  groupe?: string;
}

/** Entrée en stock. Pour un article suivi, crée ou remet en stock chaque numéro de série. */
export async function entrer(tx: Prisma.TransactionClient, c: Commun & { articleId: string; quantite: number; prixUnitaireHT?: number | null; numerosSerie?: string[] | null; retourAutorise?: boolean }) {
  if (!(c.quantite > 0)) throw erreur(400, "La quantité doit être positive.");
  await depotDuStock(tx, c.depotId);
  const a = await articleStocke(tx, c.articleId);
  const v = verifierSeries(c.quantite, c.numerosSerie, a.suiviSerie);
  if (!v.ok) throw erreur(400, `${a.code} : ${v.message}`);
  const groupe = c.groupe ?? randomUUID();
  const base = { motif: c.motif, articleId: a.id, depotId: c.depotId, prixUnitaireHT: c.prixUnitaireHT ?? null, reference: c.reference, commentaire: c.commentaire, fournisseurId: c.fournisseurId, pieceId: c.pieceId, preparationId: c.preparationId, groupe, utilisateur: c.utilisateur };
  if (!a.suiviSerie) {
    await tx.mouvementStock.create({ data: { ...base, quantite: c.quantite } });
    return;
  }
  for (const numero of v.series) {
    const existant = await tx.numeroSerie.findUnique({ where: { articleId_numero: { articleId: a.id, numero } } });
    if (existant?.statut === "EN_STOCK") throw erreur(409, `Le numéro de série ${numero} (${a.code}) est déjà en stock.`);
    if (existant && !c.retourAutorise) throw erreur(409, `Le numéro de série ${numero} (${a.code}) existe déjà (statut ${existant.statut.toLowerCase()}) : utilisez un retour client.`);
    const serie = existant
      ? await tx.numeroSerie.update({ where: { id: existant.id }, data: { statut: "EN_STOCK", depotId: c.depotId, dateSortie: null, clientId: null, pieceId: null, finGarantie: null } })
      : await tx.numeroSerie.create({ data: { articleId: a.id, numero, depotId: c.depotId } });
    await tx.mouvementStock.create({ data: { ...base, quantite: 1, numeroSerieId: serie.id } });
  }
}

/** Sortie de stock, refusée si le stock du dépôt est insuffisant ou si un numéro de série n'y est pas. */
export async function sortir(
  tx: Prisma.TransactionClient,
  c: Commun & { articleId: string; quantite: number; numerosSerie?: string[] | null; statutSerie?: "LIVRE" | "HORS_STOCK"; clientId?: string | null; dateSortie?: Date },
) {
  if (!(c.quantite > 0)) throw erreur(400, "La quantité doit être positive.");
  await depotDuStock(tx, c.depotId);
  const a = await articleStocke(tx, c.articleId);
  const v = verifierSeries(c.quantite, c.numerosSerie, a.suiviSerie);
  if (!v.ok) throw erreur(400, `${a.code} : ${v.message}`);
  await verrouillerArticle(tx, a.id);
  const dispo = await quantiteEnStock(tx, a.id, c.depotId);
  if (dispo < c.quantite) throw erreur(409, `Stock insuffisant pour ${a.code} (${a.designation}) : ${dispo} en stock, ${c.quantite} demandé(s).`);
  const groupe = c.groupe ?? randomUUID();
  const base = { motif: c.motif, articleId: a.id, depotId: c.depotId, reference: c.reference, commentaire: c.commentaire, pieceId: c.pieceId, preparationId: c.preparationId, groupe, utilisateur: c.utilisateur };
  if (!a.suiviSerie) {
    await tx.mouvementStock.create({ data: { ...base, quantite: -c.quantite } });
    return [];
  }
  const sorties = [];
  const date = c.dateSortie ?? new Date();
  for (const numero of v.series) {
    const s = await tx.numeroSerie.findUnique({ where: { articleId_numero: { articleId: a.id, numero } } });
    if (!s || s.statut !== "EN_STOCK" || s.depotId !== c.depotId) throw erreur(409, `Le numéro de série ${numero} (${a.code}) n'est pas en stock dans ce dépôt.`);
    const statut = c.statutSerie ?? "HORS_STOCK";
    const maj = await tx.numeroSerie.update({
      where: { id: s.id },
      data: { statut, depotId: null, dateSortie: date, clientId: c.clientId ?? null, pieceId: c.pieceId ?? null, finGarantie: statut === "LIVRE" ? finGarantie(date, a.garantieMois) : null },
    });
    await tx.mouvementStock.create({ data: { ...base, quantite: -1, numeroSerieId: s.id } });
    sorties.push(maj);
  }
  return sorties;
}
