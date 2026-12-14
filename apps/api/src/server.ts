import { PrismaClient } from "@prisma/client";
import { construireApp } from "./app.js";

// Charge apps/api/.env (clé de l'assistant IA, base de données…) ; Prisma ne charge que pour lui-même.
try {
  process.loadEnvFile(".env");
} catch {
  // pas de fichier .env : on garde les variables d'environnement du système
}

const prisma = new PrismaClient();
const app = construireApp(prisma);
const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: "0.0.0.0" }).catch((e) => {
  console.error(e);
  process.exit(1);
});
