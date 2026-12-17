// Réception fournisseur assistée : l'IA lit le bon de livraison (photo ou PDF) et le logiciel le rapproche
// des fournisseurs, articles et numéros de série connus. Rien n'est écrit en stock : l'écran est pré-rempli,
// l'utilisateur relit, corrige et enregistre la réception comme d'habitude. Le fichier n'est pas conservé.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { journaliser } from "../auditStore.js";
import { erreur } from "../stockStore.js";
import { societeActive } from "../societes.js";
import { normaliserSerie } from "../domain/stock.js";
import { controlerSeriesLigne, detecterTypeFichier, problemeFichierBL, rapprocherFournisseur, rapprocherLigne, TAILLE_MAX_BL, texteLignePourAssistant, type EtatSerieConnue } from "../domain/receptionBL.js";
import { IAIndisponible, IANonConfiguree } from "../ia/propositionArticle.js";
import type { LecteurBL, LectureBL } from "../ia/lectureBL.js";

const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
const TROP_LOURD = "Fichier trop volumineux (15 Mo au plus).";

export function routesReceptionBL(app: FastifyInstance, prisma: PrismaClient, lecteur: LecteurBL) {
  /** Analyse un bon de livraison (champ multipart « fichier ») et renvoie de quoi pré-remplir la réception. */
  app.post("/api/stock/reception/analyse-bl", async (req, reply) => {
    if (!req.isMultipart()) throw erreur(400, "Envoyez la photo ou le PDF du bon de livraison.");
    const f = await req.file({ limits: { fileSize: TAILLE_MAX_BL, files: 1 } });
    if (!f) throw erreur(400, "Aucun fichier reçu.");
    const octets = await f.toBuffer().catch(() => { throw erreur(413, TROP_LOURD); });
    if (f.file.truncated) throw erreur(413, TROP_LOURD);
    const type = detecterTypeFichier(octets);
    const probleme = problemeFichierBL(type, octets.length);
    if (probleme) throw erreur(probleme.statut, probleme.message);
    if (!type || type === "heic") throw erreur(415, "Type de fichier refusé."); // déjà couvert par problemeFichierBL

    let lecture: LectureBL;
    try {
      lecture = await lecteur.lire({ octets, type });
    } catch (e) {
      if (e instanceof IANonConfiguree) return reply.code(503).send({ message: e.message });
      if (e instanceof IAIndisponible) return reply.code(502).send({ message: e.message });
      throw e;
    }

    const societe = societeActive();
    const [fournisseurs, articles, refs] = await Promise.all([
      prisma.tiers.findMany({ where: { type: "FOURNISSEUR", societeId: societe.idClients }, select: { id: true, code: true, raisonSociale: true, siren: true, tvaIntracom: true } }),
      prisma.article.findMany({ where: { societeId: societe.idCatalogue }, select: { id: true, code: true, designation: true, referenceNormalisee: true, codeBarres: true, suiviSerie: true, type: true, actif: true } }),
      prisma.articleFournisseur.findMany({
        where: { article: { societeId: societe.idCatalogue }, fournisseur: { societeId: societe.idClients }, referenceFournisseur: { not: null } },
        select: { articleId: true, fournisseurId: true, referenceFournisseur: true },
      }),
    ]);
    const parId = new Map(articles.map((a) => [a.id, a]));
    const fournisseur = rapprocherFournisseur(lecture.fournisseur, fournisseurs);

    const lignes = await Promise.all(lecture.lignes.map(async (l) => {
      const r = rapprocherLigne(l, articles, refs, fournisseur.propose?.id ?? null);
      const article = r.articleId ? parId.get(r.articleId)! : null;
      const numeros = l.numerosSerie.map(normaliserSerie).filter(Boolean);
      const connues: EtatSerieConnue[] = article?.suiviSerie && numeros.length
        ? await prisma.numeroSerie.findMany({ where: { articleId: article.id, numero: { in: numeros } }, select: { numero: true, statut: true } })
        : [];
      const s = controlerSeriesLigne(l, article, connues);
      const alertes = [...l.illisible.map((c) => `Illisible : ${c}.`), ...s.alertes];
      if (article && !article.actif) alertes.push(`${article.code} est désactivé dans le catalogue.`);
      return {
        extrait: { referenceFabricant: l.referenceFabricant, referenceFournisseur: l.referenceFournisseur, designation: l.designation, quantite: l.quantite, numerosSerie: l.numerosSerie, ean: l.ean },
        articleId: r.articleId,
        confiance: r.confiance,
        motif: r.motif,
        candidats: r.candidats,
        quantite: s.quantite,
        series: s.series,
        alertes,
        texteAssistant: texteLignePourAssistant(l),
      };
    }));

    const alertes: string[] = lecture.champsIllisibles.map((c) => `Illisible : ${c}.`);
    if (!fournisseur.propose) {
      const nom = lecture.fournisseur.nom ? `« ${lecture.fournisseur.nom} »` : "du document";
      alertes.push(fournisseur.candidats.length ? `Fournisseur ${nom} à confirmer parmi les fournisseurs proches.` : `Fournisseur ${nom} introuvable parmi vos fournisseurs : choisissez-le, ou créez-le dans Clients (type fournisseur).`);
    }
    if (!lecture.numeroBL) alertes.push("N° de bon de livraison non lu : saisissez-le.");
    if (!lecture.lignes.length) alertes.push("Aucune ligne d'article lue sur le document.");
    const commentaire = [lecture.date ? `BL du ${dateFr(lecture.date)}` : null, lecture.numeroCommandeClient ? `commande ${lecture.numeroCommandeClient}` : null, lecture.remarque]
      .filter(Boolean)
      .join(" — ")
      .slice(0, 500);

    // Trace de l'analyse, sans le contenu du document (ni lignes, ni numéros).
    await prisma.$transaction((tx) =>
      journaliser(tx, {
        utilisateur,
        action: "analyse_bl",
        objet: "Reception",
        objetId: randomUUID(),
        apres: { type, octets: octets.length, modele: lecteur.modele, lignes: lignes.length, rapprochees: lignes.filter((l) => l.articleId).length, fournisseurId: fournisseur.propose?.id ?? null },
      }),
    );

    return {
      fournisseur: { lu: lecture.fournisseur, propose: fournisseur.propose, candidats: fournisseur.candidats },
      numeroBL: lecture.numeroBL,
      date: lecture.date,
      numeroCommandeClient: lecture.numeroCommandeClient,
      commentaire: commentaire || null,
      lignes,
      alertes,
    };
  });
}

/** « 2026-12-17 » -> « 17/12/2026 » ; autre format laissé tel quel. */
function dateFr(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}
