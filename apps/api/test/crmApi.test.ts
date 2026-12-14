import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { construireApp } from "../src/app.js";
import type { AnalyseurRDV, DemandeAnalyse } from "../src/ia/analyseRdv.js";

const prisma = new PrismaClient();
let derniereDemande: DemandeAnalyse | null = null;
const analyseur: AnalyseurRDV = {
  modele: "faux-modele",
  analyser: async (d) => {
    derniereDemande = d;
    return {
      synthese: { contexte: "Renouvellement des écrans de la comptabilité.", besoins: ["5 écrans 27 pouces", "Installation"], contraintes: { budget: null, delai: "fin janvier", existant: "écrans 22 pouces" }, decideurs: ["Claire Dubois (DAF)"], objections: [], prochainesEtapes: ["Envoyer le devis", "Rappeler Claire le 15/01"] },
      lignes: [
        { besoin: "Écrans 27 pouces", extrait: "Il nous faudrait cinq écrans 27 pouces", articleCode: "ECR-0001", quantite: 5, remarque: null },
        { besoin: "Installation", extrait: "vous pouvez aussi les installer", articleCode: "PRE-0001", quantite: 2, remarque: "Durée à confirmer" },
        { besoin: "Docks", extrait: "phrase inventée qui n'existe pas", articleCode: "INVENTE-99", quantite: 5, remarque: null },
      ],
    };
  },
};
const app = construireApp(prisma, { sansAuthentification: true, analyseur, ia: { proposer: async () => { throw new Error("non utilisé"); } } });
const post = (url: string, payload: unknown = {}) => app.inject({ method: "POST", url, payload: payload as object });
const put = (url: string, payload: unknown) => app.inject({ method: "PUT", url, payload: payload as object });
const get = (url: string) => app.inject({ method: "GET", url });
const TEXTE = "Paul Martin : Bonjour.\nClaire Dubois : Il nous faudrait cinq écrans 27 pouces pour la compta, et vous pouvez aussi les installer ?";
let clientId = "";
let ecran = "";
let ecranBis = "";
let oppId = "";
let rdvId = "";
let sessionId = "";

beforeAll(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE "PropositionLigne","SessionRDV","Activite","Opportunite","ElementExport","ExportComptable","Affectation","Reglement","LignePreparationSerie","LignePreparation","OrdrePreparation","MouvementStock","NumeroSerie","LignePiece","PieceVente","Compteur","ArticleFournisseur","Article","Contact","Tiers","Societe","JournalAudit" RESTART IDENTITY CASCADE`);
  await app.ready();
  clientId = (await post("/api/clients", { code: "CL00003", raisonSociale: "SOCIETE FORMAGE PLASTIQUE" })).json().id;
  const familles = (await get("/api/familles")).json() as { id: string; code: string }[];
  const ecr = familles.find((f) => f.code === "ECR")!.id;
  ecran = (await post("/api/articles", { code: "ECR-0001", designation: "Écran Dell P2726HE", familleId: ecr, prixVenteHT: 249, ecoParticipationHT: 2.13 })).json().id;
  ecranBis = (await post("/api/articles", { code: "ECR-0002", designation: "Écran Dell P2726H", familleId: ecr, prixVenteHT: 229 })).json().id;
  await post("/api/articles", { code: "PRE-0001", designation: "Installation sur site", type: "SERVICE", unite: "H", prixVenteHT: 65 });
  const depot = (await get("/api/depots")).json()[0].id;
  expect((await post("/api/stock/receptions", { depotId: depot, lignes: [{ articleId: ecran, quantite: 3 }, { articleId: ecranBis, quantite: 10 }] })).statusCode).toBeLessThan(300);
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("CRM", () => {
  it("gère une opportunité et son pipeline", async () => {
    const r = await post("/api/opportunites", { tiersId: clientId, titre: "Renouvellement écrans compta", montantEstimeHT: 1500 });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ etape: "DECOUVERTE", montantEstimeHT: 1500 });
    oppId = r.json().id;
    expect((await put(`/api/opportunites/${oppId}`, { etape: "PERDUE" })).statusCode).toBe(400);
    expect((await put(`/api/opportunites/${oppId}`, { etape: "PROPOSITION" })).json()).toMatchObject({ etape: "PROPOSITION", titre: "Renouvellement écrans compta", montantEstimeHT: 1500 });
    const p = (await get("/api/opportunites/pipeline")).json();
    expect(p.find((x: { etape: string }) => x.etape === "PROPOSITION")).toEqual({ etape: "PROPOSITION", nombre: 1, montantHT: 1500 });
  });

  it("planifie un RDV et une relance, liste ce qui est à faire", async () => {
    const r = await post("/api/activites", { type: "RDV", tiersId: clientId, opportuniteId: oppId, objet: "RDV écrans", date: "2026-12-10T09:00:00Z", lieu: "Teams" });
    expect(r.statusCode).toBe(201);
    rdvId = r.json().id;
    await post("/api/activites", { type: "TACHE", tiersId: clientId, objet: "Relancer", date: "2020-01-01T09:00:00Z" });
    const autre = (await post("/api/clients", { code: "CL00004", raisonSociale: "AUTRE" })).json().id;
    expect((await post("/api/activites", { type: "APPEL", tiersId: autre, opportuniteId: oppId, objet: "x", date: "2026-12-10T09:00:00Z" })).statusCode).toBe(400);
    expect((await put(`/api/activites/${rdvId}`, { tiersId: autre })).statusCode).toBe(400); // l'opportunité gardée n'est pas à ce client
    expect((await get(`/api/activites/${rdvId}`)).json()).toMatchObject({ objet: "RDV écrans", opportunite: { id: oppId } });
    expect((await get("/api/crm/equipe")).statusCode).toBe(200);
    const aFaire = (await get(`/api/activites?aFaire=oui&tiersId=${clientId}`)).json();
    expect(aFaire[0]).toMatchObject({ objet: "Relancer", enRetard: true });
  });

  it("trace le consentement ; un refus n'autorise que les notes du commercial", async () => {
    expect((await post(`/api/activites/${rdvId}/rdv`, { consentement: "REFUS" })).statusCode).toBe(400);
    const r = await post(`/api/activites/${rdvId}/rdv`, { consentement: "REFUS", consentementPersonne: "Claire Dubois" });
    expect(r.statusCode).toBe(201);
    expect((await post(`/api/rdv/${r.json().id}/analyser`, { source: "TRANSCRIPTION_TEAMS", texte: TEXTE })).statusCode).toBe(409);
    expect((await post(`/api/activites/${rdvId}/rdv`, { consentement: "ACCORD_ORAL", consentementPersonne: "Claire Dubois" })).statusCode).toBe(409);
    // nouveau RDV avec accord
    const rdv2 = (await post("/api/activites", { type: "RDV", tiersId: clientId, opportuniteId: oppId, objet: "RDV écrans (Teams)", date: "2026-12-11T09:00:00Z" })).json().id;
    const s = (await post(`/api/activites/${rdv2}/rdv`, { consentement: "ACCORD_ORAL", consentementPersonne: "Claire Dubois" })).json();
    expect(s.consentementLe).toBeTruthy();
    sessionId = s.id;
  });

  it("analyse : articles du catalogue seulement, stock, substitutions et extraits contrôlés", async () => {
    const r = await post(`/api/rdv/${sessionId}/analyser`, { source: "TRANSCRIPTION_TEAMS", texte: TEXTE });
    expect(r.statusCode).toBe(200);
    const s = r.json();
    expect(s.statut).toBe("ANALYSEE");
    expect(derniereDemande!.catalogue.find((a) => a.code === "ECR-0001")!.disponible).toBe(3);
    expect(JSON.stringify(derniereDemande!.catalogue)).not.toContain("249"); // aucun prix envoyé à l'IA
    const [l1, l2, l3] = s.propositions;
    expect(l1).toMatchObject({ quantite: 5, disponible: 3, extraitTrouve: true, article: { code: "ECR-0001", prixVenteHT: 249 } });
    expect(l1.substitutions).toEqual([{ id: ecranBis, code: "ECR-0002", designation: "Écran Dell P2726H", disponible: 10 }]);
    expect(l1.remarque).toMatch(/insuffisant/);
    expect(l2).toMatchObject({ disponible: null, extraitTrouve: true, article: { code: "PRE-0001" } });
    expect(l3).toMatchObject({ article: null, extraitTrouve: false });
    expect(l3.remarque).toMatch(/absent du catalogue/);
    expect(s.mentionIA).toMatch(/IA/);
  });

  it("valide : devis brouillon aux prix du catalogue, tâches, transcription purgée", async () => {
    const s = (await get(`/api/rdv/${sessionId}`)).json();
    const [l1, l2, l3] = s.propositions;
    expect((await post(`/api/rdv/${sessionId}/valider`, { creerDevis: true, taches: [] })).statusCode).toBe(409); // lignes non traitées
    expect((await put(`/api/rdv/${sessionId}/propositions/${l1.id}`, { articleId: ecranBis })).json()).toMatchObject({ statut: "MODIFIEE" });
    expect((await put(`/api/rdv/${sessionId}/propositions/${l2.id}`, { statut: "ACCEPTEE" })).statusCode).toBe(200);
    expect((await put(`/api/rdv/${sessionId}/propositions/${l3.id}`, { statut: "REJETEE" })).statusCode).toBe(200);
    const r = await post(`/api/rdv/${sessionId}/valider`, { creerDevis: true, taches: [{ objet: "Rappeler Claire", date: "2027-01-15T09:00:00Z" }] });
    expect(r.statusCode).toBe(200);
    const v = r.json();
    expect(v).toMatchObject({ statut: "VALIDEE", transcription: null });
    expect(v.transcriptionPurgeeLe).toBeTruthy();
    expect(v.propositions[0].extrait).toBe("Il nous faudrait cinq écrans 27 pouces"); // l'extrait reste
    const devis = (await get(`/api/rdv/${sessionId}/devis`)).json();
    expect(devis).toMatchObject({ type: "DEVIS", statut: "BROUILLON", opportuniteId: oppId, totalHT: 1275 });
    expect(devis.lignes.map((l: { code: string; quantite: number; prixUnitaireHT: number }) => [l.code, l.quantite, l.prixUnitaireHT])).toEqual([["ECR-0002", 5, 229], ["PRE-0001", 2, 65]]);
    const taches = (await get(`/api/activites?type=TACHE&opportuniteId=${oppId}`)).json();
    expect(taches.map((t: { objet: string }) => t.objet)).toContain("Rappeler Claire");
    expect((await post(`/api/rdv/${sessionId}/analyser`, { source: "TRANSCRIPTION_TEAMS", texte: TEXTE })).statusCode).toBe(409);
    const journal = await prisma.journalAudit.findMany({ where: { objet: "SessionRDV" } });
    expect(JSON.stringify(journal.map((j) => j.apres))).not.toContain("vous pouvez aussi les installer"); // la transcription n'est pas copiée au journal
  });

  it("fiche 360° et indicateurs", async () => {
    const f = (await get(`/api/crm/clients/${clientId}`)).json();
    expect(f.devisEnCours).toHaveLength(1);
    expect(f.opportunites).toHaveLength(1);
    expect(f.activites.length).toBeGreaterThanOrEqual(3);
    const i = (await get("/api/crm/indicateurs")).json();
    expect(i).toMatchObject({ rdvAssistes: 1, partLignesConservees: 66.7 });
  });

  it("lit un fichier .vtt et refuse les autres formats", async () => {
    const form = (nom: string, contenu: string) => {
      const b = "----limite";
      return { payload: `--${b}\r\nContent-Disposition: form-data; name="fichier"; filename="${nom}"\r\nContent-Type: text/plain\r\n\r\n${contenu}\r\n--${b}--\r\n`, headers: { "content-type": `multipart/form-data; boundary=${b}` } };
    };
    const ok = await app.inject({ method: "POST", url: "/api/rdv/lire-fichier", ...form("reunion.vtt", "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Claire>Bonjour</v>\n") });
    expect(ok.json()).toEqual({ texte: "Claire : Bonjour" });
    expect((await app.inject({ method: "POST", url: "/api/rdv/lire-fichier", ...form("reunion.mp3", "x") })).statusCode).toBe(400);
  });
});
