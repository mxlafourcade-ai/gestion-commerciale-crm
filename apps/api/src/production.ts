// Réglages propres à la mise en ligne : confiance dans le proxy HTTPS (Caddy)
// et service de l'application web construite (apps/web/dist) par l'API elle-même,
// pour n'avoir qu'une seule origine (pas de CORS, cookie de session « strict »).
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";

/**
 * Valeur de l'option `trustProxy` de Fastify, lue dans CONFIANCE_PROXY :
 * - absente ou « non » : on ne fait confiance à aucun proxy (développement) ;
 * - « oui » : on fait confiance au proxy placé devant l'API (Caddy dans docker compose,
 *   seul à pouvoir joindre l'API puisque son port n'est pas publié) ;
 * - sinon : liste d'adresses ou de plages séparées par des virgules (ex. « 172.16.0.0/12 »).
 */
export function confianceProxy(valeur = process.env.CONFIANCE_PROXY): boolean | string[] {
  const v = (valeur ?? "").trim();
  if (!v || v === "non") return false;
  if (v === "oui") return true;
  return v.split(",").map((s) => s.trim()).filter(Boolean);
}

/** Dossier de l'application web construite : WEB_DIST, sinon apps/web/dist à côté de l'API. */
export function dossierFront(): string {
  if (process.env.WEB_DIST) return resolve(process.env.WEB_DIST);
  // src/production.ts (tsx) comme dist/production.js (compilé) : deux niveaux au-dessus d'apps/api/<src|dist>.
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
}

/**
 * Sert l'application web et renvoie index.html pour toute route hors /api (repli SPA).
 * SERVIR_FRONT : « oui » l'impose (erreur si le dossier manque), « non » le désactive ;
 * absent, le front est servi si le dossier existe (jamais pendant les tests automatiques).
 * En développement, Vite (port 5173) reste utilisable comme avant avec son proxy vers /api.
 */
export function servirFront(app: FastifyInstance): boolean {
  const choix = (process.env.SERVIR_FRONT ?? "").trim();
  if (choix === "non") return false;
  const dossier = dossierFront();
  const present = existsSync(join(dossier, "index.html"));
  if (choix === "oui" && !present) throw new Error(`SERVIR_FRONT=oui mais ${dossier}/index.html est introuvable : construisez d'abord apps/web.`);
  if (!present || (choix !== "oui" && process.env.NODE_ENV === "test")) return false;

  app.register(fastifyStatic, {
    root: dossier,
    prefix: "/",
    wildcard: false, // seuls les fichiers présents au démarrage ; le reste tombe dans le repli ci-dessous
    index: false,
    setHeaders(reponse, chemin) {
      // Les fichiers de assets/ portent une empreinte dans leur nom : cache long. index.html : toujours revalidé.
      reponse.header("Cache-Control", /[\\/]assets[\\/]/.test(chemin) ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
  app.setNotFoundHandler((req, reply) => {
    const chemin = req.url.split("?")[0];
    if ((req.method === "GET" || req.method === "HEAD") && chemin !== "/api" && !chemin.startsWith("/api/")) {
      return reply.header("Cache-Control", "no-cache").type("text/html; charset=utf-8").sendFile("index.html");
    }
    // Même réponse que le 404 par défaut de Fastify pour l'API.
    return reply.code(404).send({ message: `Route ${req.method}:${req.url} not found`, error: "Not Found", statusCode: 404 });
  });
  return true;
}
