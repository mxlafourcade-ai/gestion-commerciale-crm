import { describe, expect, it } from "vitest";
import {
  controlerSeriesLigne,
  detecterTypeFichier,
  normaliserNomEntreprise,
  problemeFichierBL,
  rapprocherFournisseur,
  rapprocherLigne,
  sirenDe,
  texteLignePourAssistant,
  type ArticleRapprochable,
  type LigneLue,
} from "../src/domain/receptionBL.js";

const octets = (...o: number[]) => new Uint8Array([...o, ...new Array(200).fill(0)]);
const texte = (s: string) => new Uint8Array([...Buffer.from(s), ...new Array(200).fill(0)]);

describe("contrôle du fichier par signature", () => {
  it("reconnaît PDF, JPEG, PNG, WebP et HEIC quel que soit le nom", () => {
    expect(detecterTypeFichier(texte("%PDF-1.7\n"))).toBe("application/pdf");
    expect(detecterTypeFichier(octets(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detecterTypeFichier(octets(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(detecterTypeFichier(texte("RIFF\x10\x00\x00\x00WEBPVP8 "))).toBe("image/webp");
    expect(detecterTypeFichier(texte("\x00\x00\x00\x18ftypheic\x00\x00"))).toBe("heic");
    expect(detecterTypeFichier(texte("MZ\x90\x00 exécutable"))).toBeNull();
    expect(detecterTypeFichier(texte("<html>%PDF-"))).toBeNull();
  });

  it("refuse les types inconnus, le HEIC, les fichiers vides et les photos trop lourdes", () => {
    expect(problemeFichierBL(null, 5000)).toMatchObject({ statut: 415 });
    expect(problemeFichierBL("heic", 5000)?.message).toMatch(/HEIC/);
    expect(problemeFichierBL("image/jpeg", 50)).toMatchObject({ statut: 400 });
    expect(problemeFichierBL("image/jpeg", 4_000_000)).toMatchObject({ statut: 413 });
    expect(problemeFichierBL("application/pdf", 12_000_000)).toBeNull();
    expect(problemeFichierBL("image/png", 2_000_000)).toBeNull();
  });
});

describe("rapprochement du fournisseur", () => {
  const fournisseurs = [
    { id: "dell", code: "F001", raisonSociale: "DELL SAS", siren: "351528229", tvaIntracom: "FR20351528229" },
    { id: "ldlc", code: "F002", raisonSociale: "LDLC.com", siren: null, tvaIntracom: "FR35403554181" },
    { id: "td", code: "F003", raisonSociale: "TD SYNNEX France", siren: null, tvaIntracom: null },
    { id: "ing", code: "F004", raisonSociale: "Ingram Micro", siren: null, tvaIntracom: null },
  ];

  it("normalise noms, SIREN, SIRET et TVA", () => {
    expect(normaliserNomEntreprise("D.E.L.L. S.A.S.")).toBe("dell");
    expect(normaliserNomEntreprise("Société Générale  d'Électricité SARL")).toBe("generale d electricite");
    expect(sirenDe("FR 20 351 528 229")).toBe("351528229");
    expect(sirenDe("351 528 229 00046")).toBe("351528229");
    expect(sirenDe("DE123456789")).toBeNull();
  });

  it("trouve par SIREN, puis TVA, puis nom ; propose des candidats sinon", () => {
    expect(rapprocherFournisseur({ nom: "Autre nom", siren: "351528229", tva: null }, fournisseurs).propose).toMatchObject({ id: "dell", motif: "siren", confiance: "haute" });
    expect(rapprocherFournisseur({ nom: null, siren: null, tva: "FR20351528229" }, fournisseurs).propose).toMatchObject({ id: "dell", motif: "siren" });
    expect(rapprocherFournisseur({ nom: null, siren: null, tva: "fr35 403554181" }, fournisseurs).propose).toMatchObject({ id: "ldlc" });
    expect(rapprocherFournisseur({ nom: "TD Synnex", siren: null, tva: null }, fournisseurs).propose).toMatchObject({ id: "td", motif: "nom", confiance: "moyenne" });
    const r = rapprocherFournisseur({ nom: "Ingram Micro Distribution", siren: null, tva: null }, fournisseurs);
    expect(r.propose).toBeNull();
    expect(r.candidats.map((c) => c.id)).toEqual(["ing"]);
    expect(rapprocherFournisseur({ nom: "Inconnu", siren: "552100554", tva: null }, fournisseurs)).toEqual({ propose: null, candidats: [] });
    expect(rapprocherFournisseur(null, fournisseurs).propose).toBeNull();
  });
});

describe("rapprochement des lignes", () => {
  const art = (id: string, code: string, designation: string, ref: string | null, ean: string | null = null, suiviSerie = false): ArticleRapprochable => ({
    id, code, designation, referenceNormalisee: ref, codeBarres: ean, suiviSerie, type: "STOCKE", actif: true,
  });
  const articles = [
    art("ecran", "ECR-0001", "Écran Dell P2726HE 27 pouces", "P2726HE", "5397184912348", true),
    art("pc", "PC-0001", "Portable Dell Pro 14", "PC14250"),
    art("cable", "ACC-0001", "Câble HDMI 2 m", null),
    art("cable3", "ACC-0002", "Câble HDMI 3 m", null),
  ];
  const refs = [
    { articleId: "pc", fournisseurId: "dell", referenceFournisseur: "210-BRQX" },
    { articleId: "cable", fournisseurId: "ldlc", referenceFournisseur: "CAB-HDMI-2" },
  ];
  const ligne = (l: Partial<LigneLue>): LigneLue => ({ referenceFabricant: null, referenceFournisseur: null, designation: null, quantite: 1, numerosSerie: [], ean: null, ...l });

  it("par code-barres, référence fabricant (normalisée) et référence fournisseur", () => {
    expect(rapprocherLigne(ligne({ ean: "5397184912348" }), articles, refs, null)).toMatchObject({ articleId: "ecran", confiance: "haute", motif: "codeBarres" });
    expect(rapprocherLigne(ligne({ referenceFabricant: "p2726-he" }), articles, refs, null)).toMatchObject({ articleId: "ecran", confiance: "haute", motif: "referenceFabricant" });
    expect(rapprocherLigne(ligne({ referenceFournisseur: "210 BRQX" }), articles, refs, "dell")).toMatchObject({ articleId: "pc", confiance: "haute", motif: "referenceFournisseur" });
    // Référence connue chez un autre fournisseur : proposée, confiance moyenne.
    expect(rapprocherLigne(ligne({ referenceFournisseur: "210-BRQX" }), articles, refs, "ldlc")).toMatchObject({ articleId: "pc", confiance: "moyenne" });
    // Colonnes inversées sur le document.
    expect(rapprocherLigne(ligne({ referenceFournisseur: "P2726HE" }), articles, refs, null)).toMatchObject({ articleId: "ecran", confiance: "moyenne" });
    expect(rapprocherLigne(ligne({ referenceFabricant: "acc-0001" }), articles, refs, null)).toMatchObject({ articleId: "cable", motif: "code" });
  });

  it("ignore un EAN à la clé fausse ; ne choisit pas entre deux articles au même niveau", () => {
    expect(rapprocherLigne(ligne({ ean: "5397184912345" }), articles, refs, null).articleId).toBeNull();
    const deux = [...articles, art("ecran2", "ECR-0002", "Écran Dell P2726HE reconditionné", null, null)];
    const refsDoubles = [...refs, { articleId: "ecran2", fournisseurId: "dell", referenceFournisseur: "P2726HE" }];
    const r = rapprocherLigne(ligne({ referenceFabricant: "P2726HE", referenceFournisseur: "P2726HE" }), deux, refsDoubles, "dell");
    // ecran : référence fabricant (haute) ; ecran2 : référence fournisseur du même fournisseur (haute) : à départager.
    expect(r.articleId).toBeNull();
    expect(r.candidats.map((c) => c.id).sort()).toEqual(["ecran", "ecran2"]);
  });

  it("à défaut, propose les désignations proches sans en choisir une", () => {
    const r = rapprocherLigne(ligne({ designation: "Câble HDMI 2m noir" }), articles, refs, null);
    expect(r.articleId).toBeNull();
    expect(r.candidats[0]).toMatchObject({ motif: "designation", confiance: "faible" });
    expect(r.candidats.map((c) => c.id)).toContain("cable");
    expect(rapprocherLigne(ligne({ designation: "Serveur rack" }), articles, refs, null)).toEqual({ articleId: null, confiance: null, motif: null, candidats: [] });
  });

  it("texte transmis à l'assistant de création d'article", () => {
    expect(texteLignePourAssistant(ligne({ referenceFabricant: "P2726HE", referenceFournisseur: "210-BRQX", designation: "Dell Pro 27", ean: "5397184912348" }))).toBe("P2726HE  210-BRQX  Dell Pro 27  EAN 5397184912348");
  });
});

describe("quantités et numéros de série", () => {
  const ecran = { code: "ECR-0001", suiviSerie: true, type: "STOCKE" };
  const cable = { code: "ACC-0001", suiviSerie: false, type: "STOCKE" };

  it("garde les numéros d'un article suivi et signale les écarts", () => {
    expect(controlerSeriesLigne({ quantite: 2, numerosSerie: [" sn1", "SN2"] }, ecran)).toEqual({ quantite: 2, series: ["SN1", "SN2"], alertes: [] });
    const manque = controlerSeriesLigne({ quantite: 3, numerosSerie: ["SN1", "sn1", "SN2"] }, ecran);
    expect(manque.series).toEqual(["SN1", "SN2"]);
    expect(manque.alertes.join(" ")).toMatch(/lu deux fois : SN1/);
    expect(manque.alertes.join(" ")).toMatch(/3 unité\(s\) livrée\(s\) mais 2 numéro/);
    expect(controlerSeriesLigne({ quantite: null, numerosSerie: ["A", "B"] }, ecran).quantite).toBe(2);
  });

  it("ignore les numéros d'un article non suivi, signale les numéros déjà connus et les articles non stockés", () => {
    const c = controlerSeriesLigne({ quantite: 5, numerosSerie: ["X1"] }, cable);
    expect(c.series).toEqual([]);
    expect(c.alertes[0]).toMatch(/n'est pas suivi en série/);
    const d = controlerSeriesLigne({ quantite: 2, numerosSerie: ["SN1", "SN2"] }, ecran, [{ numero: "SN1", statut: "EN_STOCK" }, { numero: "SN2", statut: "LIVRE" }]);
    expect(d.alertes).toEqual([expect.stringMatching(/Déjà en stock : SN1/), expect.stringMatching(/Déjà connus .*SN2/)]);
    expect(controlerSeriesLigne({ quantite: 1, numerosSerie: [] }, { code: "GAR-1", suiviSerie: false, type: "GARANTIE" }).alertes[0]).toMatch(/pas un article stocké/);
    expect(controlerSeriesLigne({ quantite: null, numerosSerie: [] }, null).alertes[0]).toMatch(/Quantité livrée illisible/);
  });
});
