import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";
import { classeur } from "./outils.js";

const prisma = new PrismaClient();
const app = construireApp(prisma, { sansAuthentification: true });

function multipart(buffer: Buffer) {
  const b = "----test";
  const corps = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="fichier"; filename="clients.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${b}--\r\n`),
  ]);
  return { payload: corps, headers: { "content-type": `multipart/form-data; boundary=${b}` } };
}

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("API clients", () => {
  const fichier = () => classeur([{ "Code client": "GRP-0002", "Raison sociale": "SOCIETE DE FORMAGE PLASTIQUE (SFP)", SIREN: "627220254", "Intra-groupe (oui/non)": "oui", "Contact principal": "Jean Test" }]);

  it("analyse sans rien écrire, puis importe", async () => {
    const analyse = await app.inject({ method: "POST", url: "/api/clients/import?mode=analyse", ...multipart(await fichier()) });
    expect(analyse.json()).toMatchObject({ mode: "analyse", aCreer: 1 });
    expect(await prisma.tiers.count()).toBe(0);

    const valide = await app.inject({ method: "POST", url: "/api/clients/import?mode=valider", ...multipart(await fichier()) });
    expect(valide.json()).toMatchObject({ mode: "valider", crees: 1 });
    const t = await prisma.tiers.findFirstOrThrow({ include: { contacts: true } });
    expect(t).toMatchObject({ siren: "627220254", tvaIntracom: "FR66627220254", intraGroupe: true });
    expect(t.contacts[0]?.nom).toBe("Jean Test");
  });

  it("ignore un client déjà présent lors d'un second import", async () => {
    const r = await app.inject({ method: "POST", url: "/api/clients/import?mode=valider", ...multipart(await fichier()) });
    expect(r.json()).toMatchObject({ crees: 0 });
    expect(await prisma.tiers.count()).toBe(1);
  });

  it("crée, cherche et modifie un client, avec journal intact", async () => {
    const c = await app.inject({ method: "POST", url: "/api/clients", payload: { code: "CLI-9", raisonSociale: "Holding Lafourcade", siren: "493 318 869", intraGroupe: true } });
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    const liste = await app.inject({ url: "/api/clients?q=holding" });
    expect(liste.json()).toHaveLength(1);
    const m = await app.inject({ method: "PUT", url: `/api/clients/${id}`, payload: { ville: "Pompaire" } });
    expect(m.json()).toMatchObject({ ville: "Pompaire", intraGroupe: true, type: "CLIENT", pays: "France" });
    const journal = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(journal.filter((j) => j.objet === "Tiers")).toHaveLength(3); // import, création, modification (plus la création de la société)
    expect(verifierChaine(journal.map((j) => ({ ...j, horodatage: j.horodatage.toISOString(), avant: j.avant ?? undefined, apres: j.apres ?? undefined })))).toBe(-1);
  });

  it("refuse un SIREN invalide et un doublon", async () => {
    expect((await app.inject({ method: "POST", url: "/api/clients", payload: { code: "X", raisonSociale: "X", siren: "123456789" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/clients", payload: { code: "CLI-9", raisonSociale: "Y" } })).statusCode).toBe(409);
  });
});
