import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import cookie from "@fastify/cookie";
import { ZodError } from "zod";
import type { PrismaClient } from "@prisma/client";
import { routesClients } from "./routes/clients.js";
import { routesArticles } from "./routes/articles.js";
import { routesPieces } from "./routes/pieces.js";
import { routesStock } from "./routes/stock.js";
import { routesPreparations } from "./routes/preparations.js";
import { routesComptabilite } from "./routes/comptabilite.js";
import { controleAcces, routesUtilisateurs } from "./routes/utilisateurs.js";
import { routesCrm } from "./routes/crm.js";
import { routesSocietes } from "./routes/societes.js";
import { routesAudio } from "./routes/audio.js";
import { routesMicrosoft } from "./routes/microsoft.js";
import { ServiceMicrosoft } from "./microsoft/graph.js";
import { transcripteurParDefaut, type Transcripteur } from "./ia/transcription.js";
import { analyseurParDefaut, type AnalyseurRDV } from "./ia/analyseRdv.js";
import { fournisseurParDefaut, type FournisseurIA } from "./ia/propositionArticle.js";
import { lecteurBLParDefaut, type LecteurBL } from "./ia/lectureBL.js";
import { routesReceptionBL } from "./routes/receptionBL.js";
import { explorateurParDefaut, type ExplorateurCatalogue } from "./ia/explorationCatalogue.js";
import { routesCatalogueFournisseur } from "./routes/catalogueFournisseur.js";
import { confianceProxy, servirFront } from "./production.js";

export function construireApp(prisma: PrismaClient, options: { ia?: FournisseurIA; lecteurBL?: LecteurBL; explorateur?: ExplorateurCatalogue; analyseur?: AnalyseurRDV; transcripteur?: Transcripteur; fetchMicrosoft?: typeof fetch; sansAuthentification?: boolean } = {}) {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test", trustProxy: confianceProxy() });
  app.register(cors, { origin: process.env.WEB_ORIGIN ?? "http://localhost:5173" });
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
  app.register(cookie);
  // Contrôle d'accès sur toute l'API (désactivable uniquement pour les tests métier).
  controleAcces(app, prisma, !options.sansAuthentification);
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ message: "Données invalides.", details: err.issues });
    if ((err as { code?: string }).code === "P2002") {
      const meta = (err as { meta?: { modelName?: string } }).meta;
      const cible = JSON.stringify(meta ?? "");
      const message = meta?.modelName === "Societe"
        ? "Une société avec ce code ou ce SIREN existe déjà."
        : cible.includes("Depot")
        ? "Un dépôt avec ce code existe déjà."
        : cible.includes("ArticleFournisseur") || cible.includes("fournisseurId")
        ? "Ce fournisseur est déjà lié à cet article."
        : cible.includes("referenceNormalisee")
        ? "Un article avec cette référence fabricant existe déjà."
        : cible.includes("codeBarres")
          ? "Un article avec ce code-barres existe déjà."
          : cible.includes("Article") || cible.includes("Famille")
            ? "Ce code existe déjà."
            : "Un client avec ce code ou ce SIREN existe déjà.";
      return reply.code(409).send({ message });
    }
    const statut = (err as { statusCode?: number }).statusCode;
    if (statut && statut >= 400 && statut < 500) return reply.code(statut).send({ message: err instanceof Error ? err.message : "Requête invalide." });
    app.log.error(err);
    return reply.code(500).send({ message: "Erreur interne." });
  });
  app.get("/api/sante", { logLevel: "warn" }, async () => ({ ok: true })); // appelé toutes les 30 s par le contrôle de santé : pas de journal
  app.register(async (scope) => routesClients(scope, prisma));
  app.register(async (scope) => routesPieces(scope, prisma));
  app.register(async (scope) => routesStock(scope, prisma));
  app.register(async (scope) => routesReceptionBL(scope, prisma, options.lecteurBL ?? lecteurBLParDefaut()));
  app.register(async (scope) => routesPreparations(scope, prisma));
  app.register(async (scope) => routesComptabilite(scope, prisma));
  app.register(async (scope) => routesUtilisateurs(scope, prisma));
  app.register(async (scope) => routesSocietes(scope, prisma));
  app.register(async (scope) => routesCrm(scope, prisma, options.analyseur ?? analyseurParDefaut()));
  app.register(async (scope) => routesAudio(scope, prisma, options.transcripteur ?? transcripteurParDefaut(), { purgeAuto: process.env.NODE_ENV !== "test" }));
  app.register(async (scope) => routesMicrosoft(scope, prisma, new ServiceMicrosoft(prisma, options.fetchMicrosoft)));
  app.register(async (scope) => routesArticles(scope, prisma, options.ia ?? fournisseurParDefaut()));
  app.register(async (scope) => void routesCatalogueFournisseur(scope, prisma, options.explorateur ?? explorateurParDefaut(), { reprise: process.env.NODE_ENV !== "test" }));
  // Production : l'API sert aussi l'application web construite (une seule origine).
  servirFront(app);
  return app;
}
