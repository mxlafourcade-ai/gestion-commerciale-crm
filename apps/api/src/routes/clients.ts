import type { FastifyInstance } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { analyserClasseur } from "../domain/importClients.js";
import { lireSite } from "../domain/catalogueFournisseur.js";
import { normaliserSiren, sirenValide, tvaDepuisSiren } from "../domain/identifiants.js";
import { journaliser } from "../auditStore.js";
import { societeActive } from "../societes.js";

// Schéma sans valeurs par défaut : une modification partielle ne doit jamais écraser un champ non envoyé.
const champsClient = z.object({
  code: z.string().min(1).max(30),
  type: z.enum(["CLIENT", "PROSPECT", "FOURNISSEUR"]),
  raisonSociale: z.string().min(1).max(200),
  siren: z.string().nullish(),
  tvaIntracom: z.string().nullish(),
  intraGroupe: z.boolean(),
  adresse: z.string().nullish(),
  codePostal: z.string().nullish(),
  ville: z.string().nullish(),
  pays: z.string(),
  telephone: z.string().nullish(),
  emailFacturation: z.string().email().nullish(),
  conditionsPaiement: z.string().nullish(),
  grilleTarifaire: z.string().nullish(),
  compteComptable: z.string().trim().regex(/^[0-9A-Z]{1,17}$/, "Compte tiers : chiffres et lettres majuscules, 17 caractères au plus.").nullish(),
  siteWeb: z.string().max(500).nullish(),
});

const corpsCreation = champsClient.extend({
  type: champsClient.shape.type.default("CLIENT"),
  intraGroupe: z.boolean().default(false),
  pays: z.string().default("France"),
});


/** Site saisi ramené à une adresse complète ; vide = effacé, absent = inchangé. */
function siteNormalise(saisie: string | null | undefined): string | null | undefined {
  if (saisie == null) return saisie;
  if (!saisie.trim()) return null;
  const site = lireSite(saisie);
  if (!site) throw Object.assign(new Error("Site internet invalide. Exemple : www.dell.com/fr-fr"), { statusCode: 400 });
  return site.url;
}

export function routesClients(app: FastifyInstance, prisma: PrismaClient) {
  const utilisateur = "systeme"; // remplacé dans le journal par l'utilisateur connecté (voir auditStore)

  app.get("/api/clients", async (req) => {
    const { q } = z.object({ q: z.string().optional() }).parse(req.query);
    // Tiers du référentiel clients de la société active (le sien, ou celui qu'elle emprunte).
    return prisma.tiers.findMany({
      where: {
        societeId: societeActive().idClients,
        ...(q ? { OR: [{ raisonSociale: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { siren: { contains: q.replace(/\s/g, "") } }, { ville: { contains: q, mode: "insensitive" } }] } : {}),
      },
      orderBy: { raisonSociale: "asc" },
      include: { contacts: true },
      take: 200,
    });
  });

  app.get("/api/clients/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const t = await prisma.tiers.findFirst({ where: { id, societeId: societeActive().idClients }, include: { contacts: true } });
    return t ?? reply.code(404).send({ message: "Client introuvable." });
  });

  app.post("/api/clients", async (req, reply) => {
    const data = corpsCreation.parse(req.body);
    const siren = normaliserSiren(data.siren);
    if (siren && !sirenValide(siren)) return reply.code(400).send({ message: `SIREN invalide : ${siren}.` });
    const cree = await prisma.$transaction(async (tx) => {
      const t = await tx.tiers.create({ data: { ...data, siteWeb: siteNormalise(data.siteWeb), siren, tvaIntracom: data.tvaIntracom ?? (siren ? tvaDepuisSiren(siren) : null), societeId: societeActive().idClients } });
      await journaliser(tx, { utilisateur, action: "creation", objet: "Tiers", objetId: t.id, apres: t });
      return t;
    });
    return reply.code(201).send(cree);
  });

  app.put("/api/clients/:id", async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const data = champsClient.partial().parse(req.body);
    const siren = data.siren === undefined ? undefined : normaliserSiren(data.siren);
    if (siren && !sirenValide(siren)) return reply.code(400).send({ message: `SIREN invalide : ${siren}.` });
    const avant = await prisma.tiers.findFirst({ where: { id, societeId: societeActive().idClients } });
    if (!avant) return reply.code(404).send({ message: "Client introuvable." });
    return prisma.$transaction(async (tx) => {
      const t = await tx.tiers.update({ where: { id }, data: { ...data, siteWeb: siteNormalise(data.siteWeb), ...(siren !== undefined ? { siren } : {}) } });
      await journaliser(tx, { utilisateur, action: "modification", objet: "Tiers", objetId: id, avant, apres: t });
      return t;
    });
  });

  /** Import Excel en deux temps : mode=analyse (aperçu, rien n'est écrit) puis mode=valider. */
  app.post("/api/clients/import", async (req, reply) => {
    const { mode } = z.object({ mode: z.enum(["analyse", "valider"]).default("analyse") }).parse(req.query);
    const fichier = await req.file();
    if (!fichier) return reply.code(400).send({ message: "Aucun fichier reçu." });
    const { clients, anomalies } = await analyserClasseur(await fichier.toBuffer());
    const societe = { id: societeActive().idClients };

    // Doublons avec la base existante
    const sirens = clients.map((c) => c.siren).filter((s): s is string => !!s);
    const existants = await prisma.tiers.findMany({ where: { societeId: societe.id, OR: [{ siren: { in: sirens } }, { code: { in: clients.map((c) => c.code) } }] }, select: { siren: true, code: true } });
    const aCreer = clients.filter((c) => {
      const doublon = existants.find((e) => (c.siren && e.siren === c.siren) || e.code === c.code);
      if (doublon) anomalies.push({ ligne: c.ligne, gravite: "avertissement", message: `Déjà présent dans le logiciel (${doublon.code}) : ligne ignorée.` });
      return !doublon;
    });

    if (mode === "analyse" || anomalies.some((a) => a.gravite === "erreur")) {
      return { mode: "analyse", aCreer: aCreer.length, anomalies: anomalies.sort((a, b) => a.ligne - b.ligne), apercu: aCreer.slice(0, 50) };
    }

    await prisma.$transaction(async (tx) => {
      for (const c of aCreer) {
        const { ligne, contact, ...champs } = c;
        const t = await tx.tiers.create({ data: { ...champs, societeId: societe.id, contacts: contact ? { create: contact } : undefined } });
        await journaliser(tx, { utilisateur, action: "import", objet: "Tiers", objetId: t.id, apres: { ...t, ligne } });
      }
    });
    return { mode: "valider", crees: aCreer.length, anomalies };
  });
}
