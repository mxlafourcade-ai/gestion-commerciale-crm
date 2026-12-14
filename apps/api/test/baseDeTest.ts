// Les tests vident les tables : ils tournent sur une base à part (nom de la base + « _test »),
// jamais sur la base de travail. TEST_DATABASE_URL permet d'en imposer une autre.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export function urlBaseDeTest(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  let url = process.env.DATABASE_URL;
  if (!url && existsSync(".env")) url = /^DATABASE_URL\s*=\s*"?([^"\n]+)"?/m.exec(readFileSync(".env", "utf8"))?.[1];
  if (!url) throw new Error("DATABASE_URL introuvable (apps/api/.env) : impossible de choisir la base de test.");
  const u = new URL(url);
  const nom = u.pathname.replace(/^\//, "");
  if (!nom.endsWith("_test")) u.pathname = `/${nom}_test`;
  return u.toString();
}

/** Préparation globale : crée la base de test si besoin et applique les migrations. */
export default function setup() {
  const url = urlBaseDeTest();
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
