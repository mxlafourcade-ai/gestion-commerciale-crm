import { describe, expect, it } from "vitest";
import type { Article } from "../types";
import { ARTICLE_VIDE, champsModifies, codeBarresValide, controlerArticle, depuisArticle, depuisProposition, versApi } from "./articles";

const ecran: Article = {
  id: "a1",
  code: "ECR-0001",
  designation: "Écran Dell Pro 27 P2726HE",
  description: null,
  familleId: "f1",
  type: "STOCKE",
  marque: "Dell",
  referenceFabricant: "P2726HE",
  codeBarres: null,
  unite: "U",
  prixAchatHT: 190.4,
  prixVenteHT: 249,
  tauxTva: 20,
  ecoParticipationHT: 2.13,
  suiviSerie: true,
  garantieMois: 36,
  dureeMois: null,
  actif: true,
  notes: null,
  origine: "MANUELLE",
  createdAt: "",
  updatedAt: "",
  calcul: { prixVenteTTC: 301.36, ecoParticipationTTC: 2.56, marge: 58.6, tauxMarque: 23.53, tauxMarge: 30.78, coefficient: 1.308 },
};

describe("fiche article", () => {
  it("convertit le formulaire pour l'API", () => {
    const f = { ...ARTICLE_VIDE, designation: "  Câble HDMI 2 m ", prixAchatHT: "4,5", prixVenteHT: "12,90", tauxTva: "5.5", garantieMois: "24", unite: "u" };
    const corps = versApi(f);
    expect(corps).toMatchObject({
      designation: "Câble HDMI 2 m",
      prixAchatHT: 4.5,
      prixVenteHT: 12.9,
      tauxTva: 5.5,
      ecoParticipationHT: 0,
      garantieMois: 24,
      dureeMois: null,
      familleId: null,
      marque: null,
      unite: "U",
    });
    expect("code" in corps).toBe(false); // attribué par l'API
    expect(versApi({ ...f, code: "acc-0100" }).code).toBe("ACC-0100");
  });

  it("relit un article sans perte", () => {
    const f = depuisArticle(ecran);
    expect(f.prixAchatHT).toBe("190,40");
    expect(f.ecoParticipationHT).toBe("2,13");
    expect(versApi(f)).toMatchObject({ prixAchatHT: 190.4, prixVenteHT: 249, ecoParticipationHT: 2.13, tauxTva: 20, garantieMois: 36, code: "ECR-0001" });
  });

  it("n'envoie que les champs modifiés", () => {
    const avant = depuisArticle(ecran);
    expect(champsModifies(avant, avant)).toEqual({});
    expect(champsModifies(avant, { ...avant, prixVenteHT: "259", notes: "Promo" })).toEqual({ prixVenteHT: 259, notes: "Promo" });
    expect(champsModifies(avant, { ...avant, prixAchatHT: "190,4" })).toEqual({}); // même montant, autre écriture
    expect(champsModifies(avant, { ...avant, marque: "" })).toEqual({ marque: null });
  });

  it("contrôle la saisie", () => {
    expect(controlerArticle({ ...ARTICLE_VIDE, designation: "X" }, true)).toEqual({});
    const e = controlerArticle({ ...ARTICLE_VIDE, prixVenteHT: "12,345", codeBarres: "4006381333932", garantieMois: "2,5" }, false);
    expect(Object.keys(e).sort()).toEqual(["code", "codeBarres", "designation", "garantieMois", "prixVenteHT"]);
    expect(controlerArticle({ ...ARTICLE_VIDE, designation: "X", prixAchatHT: "190,4567" }, true)).toEqual({});
  });

  it("valide les codes-barres EAN", () => {
    expect(codeBarresValide("4006381333931")).toBe(true);
    expect(codeBarresValide("4006381333932")).toBe(false);
    expect(codeBarresValide("96385074")).toBe(true);
    expect(codeBarresValide("12345")).toBe(false);
  });

  it("pré-remplit depuis une proposition de l'IA sans prix de vente", () => {
    const f = depuisProposition({
      designation: "Écran Dell Pro 27",
      description: null,
      marque: "Dell",
      referenceFabricant: "P2726HE",
      codeBarres: null,
      familleId: "f1",
      type: "STOCKE",
      unite: "U",
      suiviSerie: true,
      garantieMois: 36,
      dureeMois: null,
      prixAchatHT: 190.4,
      prixVenteHT: null,
      tauxTva: 20,
      ecoParticipationHT: 2.13,
      origine: "IA",
    });
    expect(f).toMatchObject({ prixVenteHT: "", prixAchatHT: "190,40", ecoParticipationHT: "2,13", garantieMois: "36", actif: true, code: "" });
  });
});
