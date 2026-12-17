import { describe, expect, it } from "vitest";
import { dimensionsReduites, fichierAccepte, fusionnerLigneLue, libelleLigneLue, lienAssistantArticle, photoAConvertir } from "./receptionBL";

describe("photo du bon de livraison", () => {
  it("réduit les grandes photos en gardant les proportions, sans jamais agrandir", () => {
    expect(dimensionsReduites(4032, 3024)).toEqual({ largeur: 2400, hauteur: 1800 });
    expect(dimensionsReduites(3024, 4032)).toEqual({ largeur: 1800, hauteur: 2400 });
    expect(dimensionsReduites(1200, 900)).toEqual({ largeur: 1200, hauteur: 900 });
  });

  it("convertit les formats non lus (HEIC) et les photos lourdes ; jamais un PDF", () => {
    expect(photoAConvertir("image/heic", 1_000_000)).toBe(true);
    expect(photoAConvertir("", 1_000_000)).toBe(true);
    expect(photoAConvertir("image/jpeg", 6_000_000)).toBe(true);
    expect(photoAConvertir("image/jpeg", 900_000)).toBe(false);
    expect(photoAConvertir("application/pdf", 12_000_000)).toBe(false);
  });

  it("accepte images et PDF, y compris un HEIC sans type annoncé", () => {
    expect(fichierAccepte("image/png", "bl.png")).toBe(true);
    expect(fichierAccepte("application/pdf", "bl.pdf")).toBe(true);
    expect(fichierAccepte("", "IMG_0001.HEIC")).toBe(true);
    expect(fichierAccepte("application/vnd.ms-excel", "bl.xls")).toBe(false);
  });
});

describe("reprise des lignes lues", () => {
  it("article suivi : ajoute les numéros sans doublon", () => {
    expect(fusionnerLigneLue(null, { quantite: 2, series: ["sn1", "SN2"] }, true)).toEqual({ quantite: "", series: ["SN1", "SN2"] });
    expect(fusionnerLigneLue({ quantite: "", series: ["SN1"] }, { quantite: 2, series: ["SN1", " sn3 "] }, true)).toEqual({ quantite: "", series: ["SN1", "SN3"] });
  });

  it("article non suivi : additionne les quantités (saisie française) et ignore les numéros", () => {
    expect(fusionnerLigneLue(null, { quantite: 10, series: ["X"] }, false)).toEqual({ quantite: "10", series: [] });
    expect(fusionnerLigneLue({ quantite: "2,5", series: [] }, { quantite: 0.1, series: [] }, false)).toEqual({ quantite: "2,6", series: [] });
    expect(fusionnerLigneLue({ quantite: "3", series: [] }, { quantite: null, series: [] }, false)).toEqual({ quantite: "3", series: [] });
    expect(fusionnerLigneLue(null, { quantite: null, series: [] }, false)).toEqual({ quantite: "", series: [] });
  });

  it("libellé d'une ligne et lien vers l'assistant", () => {
    expect(libelleLigneLue({ referenceFabricant: "P2726HE", referenceFournisseur: "210-BRQX", designation: "Dell Pro 27", quantite: 1, numerosSerie: [], ean: null })).toBe("P2726HE / 210-BRQX — Dell Pro 27");
    expect(libelleLigneLue({ referenceFabricant: null, referenceFournisseur: null, designation: null, quantite: 1, numerosSerie: [], ean: null })).toBe("Ligne sans référence ni désignation");
    expect(lienAssistantArticle("P2726HE  Dell Pro 27 & co")).toBe("/articles/assistant?texte=P2726HE%20%20Dell%20Pro%2027%20%26%20co");
  });
});
