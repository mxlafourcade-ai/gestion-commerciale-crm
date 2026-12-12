import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { ZodError } from "zod";
import type { PrismaClient } from "@prisma/client";
import { routesClients } from "./routes/clients.js";

export function construireApp(prisma: PrismaClient) {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });
  app.register(cors, { origin: process.env.WEB_ORIGIN ?? "http://localhost:5173" });
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ message: "Données invalides.", details: err.issues });
    if ((err as { code?: string }).code === "P2002") return reply.code(409).send({ message: "Un client avec ce code ou ce SIREN existe déjà." });
    app.log.error(err);
    return reply.code(500).send({ message: "Erreur interne." });
  });
  app.get("/api/sante", async () => ({ ok: true }));
  app.register(async (scope) => routesClients(scope, prisma));
  return app;
}
