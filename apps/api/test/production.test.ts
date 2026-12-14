// Mise en ligne : l'API sert l'application web construite, avec repli SPA, sans gêner /api.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { confianceProxy } from "../src/production.js";

const dossier = mkdtempSync(join(tmpdir(), "front-"));
mkdirSync(join(dossier, "assets"));
writeFileSync(join(dossier, "index.html"), "<!doctype html><title>Gestion commerciale</title>");
writeFileSync(join(dossier, "assets", "index-abc123.js"), "console.log('ok');");

const anciens = { SERVIR_FRONT: process.env.SERVIR_FRONT, WEB_DIST: process.env.WEB_DIST, CONFIANCE_PROXY: process.env.CONFIANCE_PROXY };
process.env.SERVIR_FRONT = "oui";
process.env.WEB_DIST = dossier;
process.env.CONFIANCE_PROXY = "oui";
const prisma = new PrismaClient();
const app = construireApp(prisma, { sansAuthentification: true });
app.get("/api/test-ip", async (req) => ({ ip: req.ip, protocole: req.protocol }));

beforeAll(async () => {
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
  rmSync(dossier, { recursive: true, force: true });
  for (const [cle, valeur] of Object.entries(anciens)) {
    if (valeur === undefined) delete process.env[cle];
    else process.env[cle] = valeur;
  }
});

describe("Service de l'application web", () => {
  it("sert index.html à la racine et pour toute route de l'application (repli SPA)", async () => {
    for (const url of ["/", "/clients/42", "/factures?statut=validee"]) {
      const r = await app.inject({ method: "GET", url });
      expect(r.statusCode, url).toBe(200);
      expect(r.headers["content-type"]).toContain("text/html");
      expect(r.headers["cache-control"]).toBe("no-cache");
      expect(r.body).toContain("Gestion commerciale");
    }
  });

  it("sert les fichiers construits avec un cache long", async () => {
    const r = await app.inject({ method: "GET", url: "/assets/index-abc123.js" });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain("console.log");
    expect(r.headers["cache-control"]).toContain("immutable");
  });

  it("laisse l'API répondre en JSON, y compris pour une route inconnue", async () => {
    const sante = await app.inject({ method: "GET", url: "/api/sante" });
    expect(sante.json()).toEqual({ ok: true });
    const inconnue = await app.inject({ method: "GET", url: "/api/inexistante" });
    expect(inconnue.statusCode).toBe(404);
    expect(inconnue.headers["content-type"]).toContain("application/json");
    const ecriture = await app.inject({ method: "POST", url: "/clients" });
    expect(ecriture.statusCode).toBe(404);
  });

  it("fait confiance au proxy HTTPS pour l'adresse IP et le protocole", async () => {
    const r = await app.inject({ method: "GET", url: "/api/test-ip", headers: { "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https" } });
    expect(r.json()).toEqual({ ip: "203.0.113.7", protocole: "https" });
  });
});

describe("Réglage CONFIANCE_PROXY", () => {
  it("n'accorde aucune confiance par défaut", () => {
    expect(confianceProxy("")).toBe(false);
    expect(confianceProxy("non")).toBe(false);
    expect(confianceProxy("oui")).toBe(true);
    expect(confianceProxy("10.0.0.0/8, 172.16.0.0/12")).toEqual(["10.0.0.0/8", "172.16.0.0/12"]);
  });
});
