import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import { verifierChaine } from "../src/audit.js";
import { IAIndisponible } from "../src/ia/propositionArticle.js";
import type { ExplorateurCatalogue } from "../src/ia/explorationCatalogue.js";
import type { ArticleLu } from "../src/domain/catalogueFournisseur.js";
import { LecteurCatalogue } from "../src/lectureCatalogue.js";

const prisma = new PrismaClient();
const lu = (reference: string, plus: Partial<ArticleLu> = {}): ArticleLu => ({
  designation: `Produit ${reference}`, description: null, marque: "Dell", referenceFabricant: reference, referenceFournisseur: `CMD-${reference}`,
  familleCode: "ECR", type: "STOCKE", suiviSerie: true, garantieMois: 36, dureeMois: null, urlSource: "https://www.dell.com/fr-fr/ecrans", ...plus,
});
const demandes: { gamme: string; dejaVues: string[] }[] = [];
let bloquer = false;
const ia: ExplorateurCatalogue = {
  async listerGammes(d) {
    if (d.domaine === "vide.fr") return { gammes: [], remarque: null };
    return { gammes: [{ libelle: "Écrans", url: null, familleCode: "ECR" }, { libelle: "Portables", url: null, familleCode: "PC" }, { libelle: "Serveurs", url: null, familleCode: "INCONNUE" }, { libelle: "écrans", url: null, familleCode: null }], remarque: null };
  },
  async lireGamme(d) {
    demandes.push({ gamme: d.gamme.libelle, dejaVues: d.dejaVues });
    if (bloquer) await new Promise((_, non) => d.signal.addEventListener("abort", () => non(new Error("arrêt"))));
    if (d.gamme.libelle === "Serveurs") throw new IAIndisponible("Site illisible.");
    if (d.gamme.libelle === "Portables") return { articles: [lu("PC14250", { familleCode: "PC" })], complet: true, sources: "PC14250" };
    // Écrans : deux passages.
    if (!d.dejaVues.length) return { articles: [lu("P2726HE"), lu("P2726H")], complet: false, sources: "P2726HE P2726H" };
    return { articles: [lu("E2726H"), lu("FAUX999")], complet: true, sources: "E2726H" };
  },
};
const app = construireApp(prisma, { sansAuthentification: true, explorateur: ia });
const appeler = async (method: "GET" | "POST" | "PUT", url: string, payload?: object) => {
  const r = await app.inject({ method, url, payload });
  return { statut: r.statusCode, corps: r.json() };
};

let dell = "";
const etat = async () => (await appeler("GET", `/api/fournisseurs/${dell}/catalogue`)).corps;
async function attendreFin() {
  for (let i = 0; i < 200; i++) {
    const e = await etat();
    if (["PRET", "ECHEC"].includes(e.import.statut)) return e;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  throw new Error("La lecture ne se termine pas.");
}

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  dell = (await appeler("POST", "/api/clients", { code: "FRN-DELL", type: "FOURNISSEUR", raisonSociale: "DELL SAS" })).corps.id;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("catalogue d'un fournisseur lu sur son site", () => {
  it("refuse une adresse invalide ou un tiers qui n'est pas un fournisseur", async () => {
    expect((await appeler("POST", `/api/fournisseurs/${dell}/catalogue`, { site: "localhost" })).statut).toBe(400);
    const client = (await appeler("POST", "/api/clients", { code: "CL1", raisonSociale: "Client" })).corps.id;
    expect((await appeler("POST", `/api/fournisseurs/${client}/catalogue`, { site: "dell.com" })).statut).toBe(404);
    expect((await etat()).import).toBeNull();
  });

  it("explique quand aucune gamme n'est trouvée", async () => {
    await appeler("POST", `/api/fournisseurs/${dell}/catalogue`, { site: "vide.fr" });
    expect((await attendreFin()).import).toMatchObject({ statut: "ECHEC", erreur: expect.stringMatching(/Aucune gamme/) });
  });

  it("liste les gammes et retient le site sur la fiche", async () => {
    expect((await appeler("POST", `/api/fournisseurs/${dell}/catalogue`, { site: "www.dell.com/fr-fr" })).statut).toBe(202);
    const e = await attendreFin();
    expect(e.fournisseur.siteWeb).toBe("https://www.dell.com/fr-fr");
    expect(e.import.gammes.map((g: { libelle: string; familleCode: string | null }) => [g.libelle, g.familleCode])).toEqual([["Écrans", "ECR"], ["Portables", "PC"], ["Serveurs", null]]);
    expect(await prisma.article.count()).toBe(0);
  });

  it("lit les gammes en plusieurs passages ; une gamme en échec n'arrête pas les autres", async () => {
    const { import: imp } = await etat();
    const ids = imp.gammes.map((g: { id: string }) => g.id);
    expect((await appeler("POST", `/api/fournisseurs/catalogues/${imp.id}/lire`, { gammeIds: ids })).statut).toBe(202);
    const e = await attendreFin();
    expect(e.import.gammes.map((g: { statut: string; nbLignes: number; complete: boolean; erreur: string | null }) => [g.statut, g.nbLignes, g.complete, g.erreur])).toEqual([
      ["LUE", 4, true, null], ["LUE", 1, true, null], ["ECHEC", 0, false, "Site illisible."],
    ]);
    expect(demandes.filter((d) => d.gamme === "Écrans").map((d) => d.dejaVues)).toEqual([[], ["P2726HE", "P2726H"]]);
    expect(await prisma.article.count()).toBe(0);
  });

  it("crée les articles choisis, rattache ceux qui existent déjà et ne remplit aucun prix", async () => {
    await appeler("POST", "/api/articles", { designation: "Mon écran", referenceFabricant: "p2726-h", prixVenteHT: 199 });
    const { import: imp } = await etat();
    const lignes = (await appeler("GET", `/api/fournisseurs/catalogues/${imp.id}/lignes`)).corps as { id: string; referenceFabricant: string; fiable: boolean; article: unknown }[];
    expect(lignes.find((l) => l.referenceFabricant === "FAUX999")!.fiable).toBe(false);
    expect(lignes.find((l) => l.referenceFabricant === "P2726H")!.article).toMatchObject({ code: "ART-0001" });
    const ligneIds = lignes.filter((l) => l.fiable).map((l) => l.id);
    const url = `/api/fournisseurs/catalogues/${imp.id}/creer`;
    expect((await appeler("POST", url, { ligneIds })).corps).toEqual({ crees: 3, rattaches: 1 });
    // Une seconde demande ne recrée rien.
    expect((await appeler("POST", url, { ligneIds })).corps).toEqual({ crees: 0, rattaches: 0 });

    const articles = await prisma.article.findMany({ orderBy: { code: "asc" }, include: { fournisseurs: true } });
    expect(articles.map((a) => [a.code, a.referenceFabricant])).toEqual([["ART-0001", "p2726-h"], ["ECR-0001", "E2726H"], ["ECR-0002", "P2726HE"], ["PC-0001", "PC14250"]]);
    expect(articles[0]).toMatchObject({ designation: "Mon écran", origine: "MANUELLE" });
    expect(Number(articles[0]!.prixVenteHT)).toBe(199);
    expect(articles[1]).toMatchObject({ prixAchatHT: null, prixVenteHT: null, origine: "IA", suiviSerie: true });
    expect(articles.every((a) => a.fournisseurs.length === 1 && a.fournisseurs[0]!.fournisseurId === dell)).toBe(true);
    expect(articles.map((a) => a.fournisseurs[0]!.principal)).toEqual([false, true, true, true]);
  });

  it("arrête une lecture en cours, puis la reprend après un redémarrage", async () => {
    bloquer = true;
    const { import: imp } = await etat();
    const serveurs = imp.gammes[2].id;
    const lire = () => appeler("POST", `/api/fournisseurs/catalogues/${imp.id}/lire`, { gammeIds: [serveurs] });
    await lire();
    expect((await lire()).statut).toBe(409);
    expect((await appeler("POST", `/api/fournisseurs/${dell}/catalogue`, { site: "dell.com" })).statut).toBe(409);
    await appeler("POST", `/api/fournisseurs/catalogues/${imp.id}/arreter`);
    let e = await etat();
    expect(e.import.statut).toBe("PRET");
    expect(e.import.gammes[2].statut).toBe("NON_LUE");

    bloquer = false;
    await prisma.importCatalogue.update({ where: { id: imp.id }, data: { statut: "LECTURE" } });
    await prisma.gammeCatalogue.update({ where: { id: serveurs }, data: { statut: "EN_COURS" } });
    const relance = new LecteurCatalogue(prisma, ia, () => undefined);
    await relance.reprendre();
    await relance.attendre(imp.id);
    e = await etat();
    expect([e.import.statut, e.import.gammes[2].statut]).toEqual(["PRET", "ECHEC"]);
  });

  it("garde un journal d'audit intègre", async () => {
    const lignes = await prisma.journalAudit.findMany({ orderBy: { id: "asc" } });
    expect(lignes.filter((l) => l.objet === "Article").length).toBe(4);
    expect(lignes.filter((l) => l.objet === "ArticleFournisseur").length).toBe(4);
    expect(verifierChaine(lignes.map((l) => ({ ...l, horodatage: l.horodatage.toISOString(), avant: l.avant ?? undefined, apres: l.apres ?? undefined })))).toBe(-1);
  });
});
