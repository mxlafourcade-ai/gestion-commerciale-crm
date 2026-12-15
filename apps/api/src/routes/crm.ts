// CRM : opportunités, activités (RDV, appels, tâches, relances), fiche de préparation et rendez-vous assistés par l'IA.
import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { journaliser } from "../auditStore.js";
import { utilisateurCourant } from "../auth/contexte.js";
import { erreur } from "../stockStore.js";
import { arrondiQuantite, resteAPreparer } from "../domain/stock.js";
import { extraitPresent, LONGUEUR_MAX_EXTRAIT, lireVtt, mediane } from "../domain/rdv.js";
import { IAIndisponible, IANonConfiguree } from "../ia/propositionArticle.js";
import type { AnalyseurRDV } from "../ia/analyseRdv.js";
import { creer, presenter } from "./pieces.js";
import { purgerAudioSession } from "../audioStore.js";
import { societeActive } from "../societes.js";

/** Le CRM (opportunités, activités, RDV) est propre à la société active ; les clients sont ceux de son référentiel. */
const maSociete = () => ({ societeId: societeActive().id });
const sessionDeLaSociete = (sid: string): Prisma.SessionRDVWhereInput => ({ id: sid, activite: maSociete() });

async function verifierTiers(tx: Prisma.TransactionClient | PrismaClient, tiersId: string) {
  const t = await tx.tiers.findFirst({ where: { id: tiersId, societeId: societeActive().idClients }, select: { id: true } });
  if (!t) throw erreur(400, "Client introuvable.");
}

const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)
const id = z.object({ id: z.string().uuid() });
const ETAPES = ["DECOUVERTE", "PROPOSITION", "NEGOCIATION", "GAGNEE", "PERDUE"] as const;
const TYPES = ["RDV", "APPEL", "EMAIL", "TACHE", "NOTE"] as const;
const num = (v: unknown) => (v == null ? null : Number(v));

// Modifications partielles : aucun champ par défaut (règle du dépôt).
const champsOpportunite = z.object({
  tiersId: z.string().uuid(),
  titre: z.string().trim().min(1).max(200),
  etape: z.enum(ETAPES),
  montantEstimeHT: z.number().min(0).max(100_000_000).nullable(),
  dateCloturePrevue: z.coerce.date().nullable(),
  commercialId: z.string().uuid().nullable(),
  motifPerte: z.string().max(500).nullable(),
  notes: z.string().max(4000).nullable(),
});
const champsActivite = z.object({
  type: z.enum(TYPES),
  tiersId: z.string().uuid(),
  opportuniteId: z.string().uuid().nullable(),
  contactId: z.string().uuid().nullable(),
  responsableId: z.string().uuid().nullable(),
  objet: z.string().trim().min(1).max(200),
  date: z.coerce.date(),
  dureeMinutes: z.number().int().min(0).max(24 * 60).nullable(),
  lieu: z.string().max(200).nullable(),
  compteRendu: z.string().max(20_000).nullable(),
  faite: z.boolean(),
  outlookEventId: z.string().max(500).nullable(), // RDV importé de l'agenda Outlook
  teamsJoinUrl: z.string().url().max(2000).nullable(),
});

const presenterOpportunite = <T extends { montantEstimeHT: Prisma.Decimal | null }>(o: T) => ({ ...o, montantEstimeHT: num(o.montantEstimeHT) });

/** Disponible (en stock moins réservé par les commandes en cours) des articles stockés. */
async function disponibilites(tx: Prisma.TransactionClient | PrismaClient, articleIds: string[]) {
  const [sommes, lignes] = await Promise.all([
    tx.mouvementStock.groupBy({ by: ["articleId"], where: { articleId: { in: articleIds }, depot: { societeId: societeActive().idStock } }, _sum: { quantite: true } }),
    tx.lignePiece.findMany({
      where: { type: "ARTICLE", articleId: { in: articleIds }, piece: { type: "COMMANDE", statut: "EN_COURS", societeId: { in: societeActive().societesDuStock } } },
      select: { articleId: true, quantite: true, lignesPreparation: { where: { preparation: { statut: "VALIDEE" } }, select: { quantitePreparee: true } } },
    }),
  ]);
  const dispo = new Map(articleIds.map((i) => [i, 0]));
  for (const s of sommes) dispo.set(s.articleId, Number(s._sum.quantite ?? 0));
  for (const l of lignes) dispo.set(l.articleId!, (dispo.get(l.articleId!) ?? 0) - resteAPreparer(Number(l.quantite), l.lignesPreparation.map((p) => Number(p.quantitePreparee))));
  for (const [k, v] of dispo) dispo.set(k, arrondiQuantite(v));
  return dispo;
}

const inclureSession = {
  activite: { include: { tiers: { select: { id: true, code: true, raisonSociale: true } }, opportunite: { select: { id: true, titre: true } } } },
  devis: { select: { id: true, numero: true, statut: true } },
  propositions: { orderBy: { ordre: "asc" }, include: { article: { select: { id: true, code: true, designation: true, prixVenteHT: true, type: true, unite: true } } } },
} satisfies Prisma.SessionRDVInclude;

function presenterSession(s: Prisma.SessionRDVGetPayload<{ include: typeof inclureSession }>) {
  return {
    ...s,
    propositions: s.propositions.map((p) => ({
      ...p,
      quantite: Number(p.quantite),
      disponible: num(p.disponible),
      article: p.article ? { ...p.article, prixVenteHT: num(p.article.prixVenteHT) } : null,
    })),
    mentionIA: "Synthèse et propositions générées par une IA, à vérifier avant tout envoi.",
  };
}

export function routesCrm(app: FastifyInstance, prisma: PrismaClient, analyseur: AnalyseurRDV) {
  // ---------- Opportunités ----------

  app.get("/api/opportunites", async (req) => {
    const q = z.object({ etape: z.enum(ETAPES).optional(), tiersId: z.string().uuid().optional(), commercialId: z.string().uuid().optional(), ouvertes: z.enum(["oui"]).optional() }).parse(req.query);
    const liste = await prisma.opportunite.findMany({
      where: { ...maSociete(), etape: q.etape ?? (q.ouvertes ? { notIn: ["GAGNEE", "PERDUE"] } : undefined), tiersId: q.tiersId, commercialId: q.commercialId },
      orderBy: [{ dateCloturePrevue: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 500,
      include: { tiers: { select: { id: true, code: true, raisonSociale: true } }, commercial: { select: { id: true, nom: true } }, _count: { select: { activites: true, devis: true } } },
    });
    return liste.map(presenterOpportunite);
  });

  /** Pipeline : nombre et montant estimé par étape (opportunités ouvertes et gagnées/perdues de l'année). */
  app.get("/api/opportunites/pipeline", async () => {
    const debutAnnee = new Date(new Date().getFullYear(), 0, 1);
    const g = await prisma.opportunite.groupBy({
      by: ["etape"],
      where: { ...maSociete(), OR: [{ etape: { in: ["DECOUVERTE", "PROPOSITION", "NEGOCIATION"] } }, { updatedAt: { gte: debutAnnee } }] },
      _count: true,
      _sum: { montantEstimeHT: true },
    });
    return ETAPES.map((e) => { const x = g.find((y) => y.etape === e); return { etape: e, nombre: x?._count ?? 0, montantHT: num(x?._sum.montantEstimeHT) ?? 0 }; });
  });

  app.get("/api/opportunites/:id", async (req) => {
    const { id: oid } = id.parse(req.params);
    const o = await prisma.opportunite.findFirst({
      where: { id: oid, ...maSociete() },
      include: {
        tiers: { select: { id: true, code: true, raisonSociale: true } },
        commercial: { select: { id: true, nom: true } },
        activites: { orderBy: { date: "desc" }, include: { session: { select: { id: true, statut: true } } } },
        devis: { orderBy: { date: "desc" }, select: { id: true, numero: true, statut: true, date: true, totalHT: true } },
      },
    });
    if (!o) throw erreur(404, "Opportunité introuvable.");
    return { ...presenterOpportunite(o), devis: o.devis.map((d) => ({ ...d, totalHT: Number(d.totalHT) })) };
  });

  app.post("/api/opportunites", async (req, reply) => {
    const data = champsOpportunite.partial({ etape: true, montantEstimeHT: true, dateCloturePrevue: true, commercialId: true, motifPerte: true, notes: true }).parse(req.body);
    const o = await prisma.$transaction(async (tx) => {
      await verifierTiers(tx, data.tiersId);
      const o = await tx.opportunite.create({ data: { ...data, ...maSociete(), commercialId: data.commercialId !== undefined ? data.commercialId : (utilisateurCourant()?.id ?? null) } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Opportunite", objetId: o.id, apres: o });
      return o;
    });
    return reply.code(201).send(presenterOpportunite(o));
  });

  app.put("/api/opportunites/:id", async (req) => {
    const { id: oid } = id.parse(req.params);
    const data = champsOpportunite.partial().parse(req.body);
    if (data.etape === "PERDUE" && !data.motifPerte) {
      const avant = await prisma.opportunite.findFirst({ where: { id: oid, ...maSociete() }, select: { motifPerte: true } });
      if (!avant?.motifPerte) throw erreur(400, "Indiquez le motif de la perte (prix, délai, concurrent…).");
    }
    return prisma.$transaction(async (tx) => {
      const avant = await tx.opportunite.findFirst({ where: { id: oid, ...maSociete() } });
      if (!avant) throw erreur(404, "Opportunité introuvable.");
      if (data.tiersId) await verifierTiers(tx, data.tiersId);
      const o = await tx.opportunite.update({ where: { id: oid }, data });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Opportunite", objetId: oid, avant, apres: o });
      return presenterOpportunite(o);
    });
  });

  // ---------- Activités ----------

  app.get("/api/activites", async (req) => {
    const q = z.object({
      tiersId: z.string().uuid().optional(),
      opportuniteId: z.string().uuid().optional(),
      type: z.enum(TYPES).optional(),
      aFaire: z.enum(["oui"]).optional(), // tâches, relances et RDV non faits
      mesActivites: z.enum(["oui"]).optional(),
      du: z.coerce.date().optional(),
      au: z.coerce.date().optional(),
    }).parse(req.query);
    const moi = utilisateurCourant();
    const liste = await prisma.activite.findMany({
      where: {
        ...maSociete(),
        tiersId: q.tiersId,
        opportuniteId: q.opportuniteId,
        type: q.type,
        ...(q.aFaire ? { faite: false } : {}),
        ...(q.mesActivites && moi ? { responsableId: moi.id } : {}),
        ...(q.du || q.au ? { date: { gte: q.du, lte: q.au } } : {}),
      },
      orderBy: { date: q.aFaire ? "asc" : "desc" },
      take: 500,
      include: {
        tiers: { select: { id: true, code: true, raisonSociale: true } },
        opportunite: { select: { id: true, titre: true } },
        contact: { select: { id: true, nom: true } },
        responsable: { select: { id: true, nom: true } },
        session: { select: { id: true, statut: true } },
      },
    });
    return liste.map((a) => ({ ...a, enRetard: !a.faite && a.date < new Date() }));
  });

  app.get("/api/activites/:id", async (req) => {
    const { id: aid } = id.parse(req.params);
    const a = await prisma.activite.findFirst({
      where: { id: aid, ...maSociete() },
      include: { tiers: { select: { id: true, code: true, raisonSociale: true } }, opportunite: { select: { id: true, titre: true } }, contact: { select: { id: true, nom: true } }, responsable: { select: { id: true, nom: true } }, session: { select: { id: true, statut: true } } },
    });
    if (!a) throw erreur(404, "Activité introuvable.");
    return { ...a, enRetard: !a.faite && a.date < new Date() };
  });

  /** Comptes actifs (id et nom seulement), pour confier une activité ou une opportunité à un collègue. */
  app.get("/api/crm/equipe", async () => prisma.utilisateur.findMany({ where: { actif: true, societes: { some: { id: societeActive().id } } }, orderBy: { nom: "asc" }, select: { id: true, nom: true } }));

  app.post("/api/activites", async (req, reply) => {
    const data = champsActivite.partial({ opportuniteId: true, contactId: true, responsableId: true, dureeMinutes: true, lieu: true, compteRendu: true, faite: true, outlookEventId: true, teamsJoinUrl: true }).parse(req.body);
    const a = await prisma.$transaction(async (tx) => {
      await verifierLiens(tx, data);
      const a = await tx.activite.create({ data: { ...data, ...maSociete(), responsableId: data.responsableId !== undefined ? data.responsableId : (utilisateurCourant()?.id ?? null) } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Activite", objetId: a.id, apres: a });
      return a;
    });
    return reply.code(201).send(a);
  });

  app.put("/api/activites/:id", async (req) => {
    const { id: aid } = id.parse(req.params);
    const data = champsActivite.partial().parse(req.body);
    return prisma.$transaction(async (tx) => {
      const avant = await tx.activite.findFirst({ where: { id: aid, ...maSociete() } });
      if (!avant) throw erreur(404, "Activité introuvable.");
      // Les liens gardés doivent rester cohérents avec le client, même s'ils ne sont pas renvoyés.
      await verifierLiens(tx, {
        tiersId: data.tiersId ?? avant.tiersId,
        opportuniteId: data.opportuniteId !== undefined ? data.opportuniteId : avant.opportuniteId,
        contactId: data.contactId !== undefined ? data.contactId : avant.contactId,
      });
      const a = await tx.activite.update({ where: { id: aid }, data });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Activite", objetId: aid, avant, apres: a });
      return a;
    });
  });

  async function verifierLiens(tx: Prisma.TransactionClient, d: { tiersId: string; opportuniteId?: string | null; contactId?: string | null }) {
    await verifierTiers(tx, d.tiersId);
    if (d.opportuniteId) {
      const o = await tx.opportunite.findFirst({ where: { id: d.opportuniteId, ...maSociete() }, select: { tiersId: true } });
      if (!o || o.tiersId !== d.tiersId) throw erreur(400, "L'opportunité n'appartient pas à ce client.");
    }
    if (d.contactId) {
      const c = await tx.contact.findUnique({ where: { id: d.contactId }, select: { tiersId: true } });
      if (!c || c.tiersId !== d.tiersId) throw erreur(400, "Le contact n'appartient pas à ce client.");
    }
  }

  // ---------- Fiche client 360° / préparation de RDV ----------

  app.get("/api/crm/clients/:id", async (req) => {
    const { id: tid } = id.parse(req.params);
    const client = await prisma.tiers.findFirst({ where: { id: tid, societeId: societeActive().idClients }, include: { contacts: true } });
    if (!client) throw erreur(404, "Client introuvable.");
    const dans90j = new Date(Date.now() + 90 * 86400_000);
    // Parc : matériel livré à ce client par les commandes de la société active.
    const commandes = (await prisma.pieceVente.findMany({ where: { clientId: tid, ...maSociete() }, select: { id: true } })).map((p) => p.id);
    const [pieces, opportunites, activites, parc] = await Promise.all([
      prisma.pieceVente.findMany({ where: { clientId: tid, ...maSociete(), statut: { not: "ANNULEE" } }, orderBy: { date: "desc" }, take: 50, select: { id: true, type: true, numero: true, statut: true, date: true, objet: true, totalHT: true, totalTTC: true } }),
      prisma.opportunite.findMany({ where: { tiersId: tid, ...maSociete() }, orderBy: { updatedAt: "desc" }, take: 50 }),
      prisma.activite.findMany({ where: { tiersId: tid, ...maSociete() }, orderBy: { date: "desc" }, take: 100, include: { responsable: { select: { nom: true } }, session: { select: { id: true, statut: true } } } }),
      prisma.numeroSerie.findMany({ where: { clientId: tid, statut: "LIVRE", pieceId: { in: commandes } }, orderBy: { finGarantie: "asc" }, include: { article: { select: { code: true, designation: true } } } }),
    ]);
    return {
      client,
      devisEnCours: pieces.filter((p) => p.type === "DEVIS" && ["BROUILLON", "ENVOYE"].includes(p.statut)).map((p) => ({ ...p, totalHT: Number(p.totalHT), totalTTC: Number(p.totalTTC) })),
      pieces: pieces.map((p) => ({ ...p, totalHT: Number(p.totalHT), totalTTC: Number(p.totalTTC) })),
      opportunites: opportunites.map(presenterOpportunite),
      activites,
      parc,
      garantiesAEcheance: parc.filter((s) => s.finGarantie && s.finGarantie <= dans90j),
    };
  });

  // ---------- Rendez-vous assisté ----------

  /** Ouvre la session d'un RDV : le consentement (ou le refus) est tracé avant toute analyse. */
  app.post("/api/activites/:id/rdv", async (req, reply) => {
    const { id: aid } = id.parse(req.params);
    const data = z.object({ consentement: z.enum(["ACCORD_ORAL", "ACCORD_ECRIT", "REFUS"]), consentementPersonne: z.string().trim().min(2).max(200) }).parse(req.body);
    const s = await prisma.$transaction(async (tx) => {
      const a = await tx.activite.findFirst({ where: { id: aid, ...maSociete() }, include: { session: true } });
      if (!a || a.type !== "RDV") throw erreur(404, "Rendez-vous introuvable.");
      if (a.session) throw erreur(409, "Le consentement de ce rendez-vous est déjà enregistré.");
      const s = await tx.sessionRDV.create({ data: { activiteId: aid, ...data, consentementLe: new Date(), consentementSaisiPar: utilisateurCourant()?.identifiant ?? utilisateur }, include: inclureSession });
      await journaliser(tx, { utilisateur, action: "consentement_rdv", objet: "SessionRDV", objetId: s.id, apres: { activiteId: aid, ...data, le: s.consentementLe } });
      return s;
    });
    return reply.code(201).send(presenterSession(s));
  });

  app.get("/api/rdv/:id", async (req) => {
    const { id: sid } = id.parse(req.params);
    const s = await prisma.sessionRDV.findFirst({ where: sessionDeLaSociete(sid), include: inclureSession });
    if (!s) throw erreur(404, "Rendez-vous introuvable.");
    return presenterSession(s);
  });

  /** Lit un fichier de transcription (.vtt téléchargé depuis Teams, ou .txt) et renvoie le texte, sans rien enregistrer. */
  app.post("/api/rdv/lire-fichier", async (req) => {
    const f = await req.file();
    if (!f) throw erreur(400, "Aucun fichier reçu.");
    if (!/\.(vtt|txt)$/i.test(f.filename)) throw erreur(400, "Format accepté : .vtt (transcription Teams) ou .txt. Dans Teams : Transcription > Télécharger > .vtt.");
    const texte = lireVtt((await f.toBuffer()).toString("utf8"));
    if (!texte.trim()) throw erreur(400, "Le fichier ne contient aucun texte.");
    return { texte };
  });

  /** Analyse du texte par l'IA : synthèse et propositions de lignes, uniquement des articles du catalogue. */
  app.post("/api/rdv/:id/analyser", async (req, reply) => {
    const { id: sid } = id.parse(req.params);
    const data = z.object({ source: z.enum(["TRANSCRIPTION_TEAMS", "TRANSCRIPTION_AUTRE", "NOTES_COMMERCIAL"]), texte: z.string().trim().min(20, "Texte trop court pour une analyse.").max(200_000) }).parse(req.body);
    const s = await prisma.sessionRDV.findFirst({ where: sessionDeLaSociete(sid), include: { activite: { include: { tiers: true } } } });
    if (!s) throw erreur(404, "Rendez-vous introuvable.");
    if (s.statut === "VALIDEE") throw erreur(409, "Ce rendez-vous est déjà validé.");
    if (s.consentement === "REFUS" && data.source !== "NOTES_COMMERCIAL") {
      throw erreur(409, "Le client a refusé l'enregistrement : seules les notes du commercial peuvent être analysées.");
    }
    const articles = await prisma.article.findMany({ where: { actif: true, societeId: societeActive().idCatalogue }, include: { famille: { select: { code: true, libelle: true } } } });
    const stockes = articles.filter((a) => a.type === "STOCKE").map((a) => a.id);
    const dispo = await disponibilites(prisma, stockes);
    let analyse;
    try {
      analyse = await analyseur.analyser({
        texte: data.texte,
        source: data.source,
        client: s.activite.tiers.raisonSociale,
        catalogue: articles.map((a) => ({ code: a.code, designation: a.designation, marque: a.marque, referenceFabricant: a.referenceFabricant, famille: a.famille?.libelle ?? null, type: a.type, disponible: a.type === "STOCKE" ? dispo.get(a.id) ?? 0 : null })),
      });
    } catch (e) {
      if (e instanceof IANonConfiguree) return reply.code(503).send({ message: e.message });
      if (e instanceof IAIndisponible) return reply.code(502).send({ message: e.message });
      throw e;
    }
    const parCode = new Map(articles.map((a) => [a.code.toUpperCase(), a]));
    const propositions = analyse.lignes.slice(0, 100).map((l, i) => {
      const a = l.articleCode ? parCode.get(l.articleCode.trim().toUpperCase()) : undefined;
      const remarques = [l.remarque];
      if (l.articleCode && !a) remarques.push(`Code « ${l.articleCode} » absent du catalogue : choisissez l'article.`);
      const quantite = Number.isFinite(l.quantite) && l.quantite > 0 ? Math.min(l.quantite, 100_000) : 1;
      const disponible = a?.type === "STOCKE" ? dispo.get(a.id) ?? 0 : null;
      let substitutions: { id: string; code: string; designation: string; disponible: number }[] | null = null;
      if (a && disponible != null && disponible < quantite) {
        substitutions = articles
          .filter((b) => b.id !== a.id && b.type === "STOCKE" && b.familleId && b.familleId === a.familleId && (dispo.get(b.id) ?? 0) >= quantite)
          .slice(0, 5)
          .map((b) => ({ id: b.id, code: b.code, designation: b.designation, disponible: dispo.get(b.id) ?? 0 }));
        remarques.push(`Stock disponible insuffisant (${disponible} pour ${quantite}).`);
      }
      const extrait = l.extrait.slice(0, LONGUEUR_MAX_EXTRAIT);
      const trouve = extraitPresent(extrait, data.texte);
      if (!trouve) remarques.push("Extrait introuvable mot pour mot dans le texte : vérifiez la justification.");
      return {
        ordre: i + 1,
        besoin: l.besoin.slice(0, 500),
        extrait,
        extraitTrouve: trouve,
        articleId: a?.id ?? null,
        quantite,
        disponible,
        substitutions: substitutions ?? undefined,
        remarque: remarques.filter(Boolean).join(" ") || null,
      };
    });
    const resultat = await prisma.$transaction(async (tx) => {
      await tx.propositionLigne.deleteMany({ where: { sessionId: sid } });
      const maj = await tx.sessionRDV.update({
        where: { id: sid },
        data: { source: data.source, transcription: data.texte, synthese: analyse.synthese, modeleIA: analyseur.modele, statut: "ANALYSEE", propositions: { create: propositions } },
        include: inclureSession,
      });
      await journaliser(tx, { utilisateur, action: "analyse_ia_rdv", objet: "SessionRDV", objetId: sid, apres: { source: data.source, modele: analyseur.modele, lignes: propositions.length } });
      return maj;
    });
    // Le texte est accepté : l'enregistrement audio n'a plus de raison d'être conservé.
    if (resultat.audioFichier && (await purgerAudioSession(prisma, sid))) return presenterSession(await prisma.sessionRDV.findUniqueOrThrow({ where: { id: sid }, include: inclureSession }));
    return presenterSession(resultat);
  });

  /** Le commercial accepte, modifie ou rejette une ligne proposée. */
  app.put("/api/rdv/:id/propositions/:pid", async (req) => {
    const { id: sid, pid } = z.object({ id: z.string().uuid(), pid: z.string().uuid() }).parse(req.params);
    const data = z.object({ statut: z.enum(["PROPOSEE", "ACCEPTEE", "MODIFIEE", "REJETEE"]).optional(), articleId: z.string().uuid().nullable().optional(), quantite: z.number().positive().max(100_000).optional() }).parse(req.body);
    return prisma.$transaction(async (tx) => {
      const p = await tx.propositionLigne.findFirst({ where: { id: pid, session: sessionDeLaSociete(sid) }, include: { session: { select: { statut: true } } } });
      if (!p || p.sessionId !== sid) throw erreur(404, "Ligne proposée introuvable.");
      if (p.session.statut === "VALIDEE") throw erreur(409, "Ce rendez-vous est déjà validé.");
      if (data.articleId) {
        const a = await tx.article.findFirst({ where: { id: data.articleId, societeId: societeActive().idCatalogue }, select: { actif: true } });
        if (!a?.actif) throw erreur(400, "Article introuvable ou inactif.");
      }
      const modifie = (data.articleId !== undefined && data.articleId !== p.articleId) || (data.quantite !== undefined && data.quantite !== Number(p.quantite));
      const statut = data.statut ?? (modifie ? "MODIFIEE" : p.statut);
      const disponible = data.articleId !== undefined && data.articleId ? (await disponibilites(tx, [data.articleId])).get(data.articleId) ?? null : undefined;
      return tx.propositionLigne.update({ where: { id: pid }, data: { ...data, statut, ...(disponible !== undefined ? { disponible } : {}) } });
    });
  });

  /**
   * Validation par le commercial : crée le devis en brouillon avec les lignes acceptées (prix du catalogue),
   * les tâches de suivi choisies, puis purge la transcription (seuls la synthèse et les extraits restent).
   */
  app.post("/api/rdv/:id/valider", async (req, reply) => {
    const { id: sid } = id.parse(req.params);
    const data = z.object({
      synthese: z.record(z.string(), z.unknown()).optional(), // synthèse corrigée par le commercial
      creerDevis: z.boolean(),
      taches: z.array(z.object({ objet: z.string().trim().min(1).max(200), date: z.coerce.date() })).max(20),
    }).parse(req.body);
    const r = await prisma.$transaction(async (tx) => {
      const s = await tx.sessionRDV.findFirst({ where: sessionDeLaSociete(sid), include: { activite: true, propositions: { orderBy: { ordre: "asc" }, include: { article: true } } } });
      if (!s) throw erreur(404, "Rendez-vous introuvable.");
      if (s.statut !== "ANALYSEE") throw erreur(409, s.statut === "VALIDEE" ? "Ce rendez-vous est déjà validé." : "Analysez d'abord le rendez-vous.");
      const retenues = s.propositions.filter((p) => (p.statut === "ACCEPTEE" || p.statut === "MODIFIEE") && p.article);
      if (s.propositions.some((p) => p.statut === "PROPOSEE")) throw erreur(409, "Acceptez, modifiez ou rejetez chaque ligne proposée avant de valider.");
      let devisId: string | null = null;
      if (data.creerDevis) {
        if (!retenues.length) throw erreur(409, "Aucune ligne retenue : rien à mettre dans le devis.");
        const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short" }).format(s.activite.date);
        const devis = await creer(tx, {
          type: "DEVIS",
          clientId: s.activite.tiersId,
          objet: `Suite au rendez-vous du ${jour}`.slice(0, 200),
          lignes: retenues.map((p) => ({
            type: "ARTICLE" as const,
            articleId: p.article!.id,
            designation: p.article!.designation,
            quantite: Number(p.quantite),
            prixUnitaireHT: p.article!.prixVenteHT == null ? 0 : Number(p.article!.prixVenteHT),
            remisePct: 0,
            tauxTva: Number(p.article!.tauxTva),
            ecoParticipationHT: Number(p.article!.ecoParticipationHT),
          })),
        });
        devisId = devis.id;
        if (s.activite.opportuniteId) await tx.pieceVente.update({ where: { id: devis.id }, data: { opportuniteId: s.activite.opportuniteId } });
      }
      for (const t of data.taches) {
        await tx.activite.create({ data: { ...maSociete(), type: "TACHE", tiersId: s.activite.tiersId, opportuniteId: s.activite.opportuniteId, responsableId: utilisateurCourant()?.id ?? s.activite.responsableId, objet: t.objet, date: t.date } });
      }
      const maj = await tx.sessionRDV.update({
        where: { id: sid },
        data: { statut: "VALIDEE", devisId, transcription: null, transcriptionPurgeeLe: new Date(), ...(data.synthese ? { synthese: data.synthese as Prisma.InputJsonValue } : {}) },
        include: inclureSession,
      });
      await tx.activite.update({ where: { id: s.activiteId }, data: { faite: true } });
      if (s.audioFichier) await purgerAudioSession(tx, sid);
      await journaliser(tx, { utilisateur, action: "validation_rdv", objet: "SessionRDV", objetId: sid, apres: { devisId, lignesRetenues: retenues.length, lignesProposees: s.propositions.length, taches: data.taches.length, transcriptionPurgee: true } });
      return maj;
    });
    return reply.code(200).send(presenterSession(r));
  });

  // ---------- Indicateurs ----------

  app.get("/api/crm/indicateurs", async () => {
    const sessions = await prisma.sessionRDV.findMany({ where: { statut: "VALIDEE", activite: maSociete() }, include: { activite: { select: { date: true } }, devis: { select: { createdAt: true } }, propositions: { select: { statut: true } } } });
    const delais = sessions.filter((s) => s.devis).map((s) => Math.max(0, (s.devis!.createdAt.getTime() - s.activite.date.getTime()) / 3600_000));
    const lignes = sessions.flatMap((s) => s.propositions);
    const gardees = lignes.filter((l) => l.statut === "ACCEPTEE" || l.statut === "MODIFIEE").length;
    const devis = await prisma.pieceVente.groupBy({ by: ["statut"], where: { ...maSociete(), type: "DEVIS", statut: { in: ["ACCEPTE", "REFUSE"] } }, _count: true });
    const acceptes = devis.find((d) => d.statut === "ACCEPTE")?._count ?? 0;
    const refuses = devis.find((d) => d.statut === "REFUSE")?._count ?? 0;
    return {
      rdvAssistes: sessions.length,
      delaiMedianHeures: mediane(delais),
      partLignesConservees: lignes.length ? Math.round((gardees / lignes.length) * 1000) / 10 : null,
      tauxTransformationDevis: acceptes + refuses ? Math.round((acceptes / (acceptes + refuses)) * 1000) / 10 : null,
    };
  });

  // Le devis créé est renvoyé tel que la gestion commerciale le présente.
  app.get("/api/rdv/:id/devis", async (req) => {
    const { id: sid } = id.parse(req.params);
    const s = await prisma.sessionRDV.findFirst({ where: sessionDeLaSociete(sid), select: { devis: { include: { lignes: true } } } });
    if (!s?.devis) throw erreur(404, "Aucun devis pour ce rendez-vous.");
    return presenter(s.devis);
  });
}
