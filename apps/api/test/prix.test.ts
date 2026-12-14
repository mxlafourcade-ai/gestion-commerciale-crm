import { describe, expect, it } from "vitest";
import { arrondiCentime, calculerPrix, prixDepuisCoefficient, versUnites } from "../src/domain/prix.js";

describe("prix", () => {
  it("lit les montants à la française et sans erreur de flottant", () => {
    expect(versUnites("190,40")).toBe(1_904_000);
    expect(versUnites(0.1)).toBe(1000);
    expect(versUnites("1 234,5")).toBe(12_345_000);
    expect(versUnites("2.12345")).toBe(21_235); // arrondi au dix-millième
    expect(() => versUnites("abc")).toThrow();
  });

  it("arrondit au centime, demi s'éloignant de zéro", () => {
    expect(arrondiCentime(1_234_550)).toBe(123.46);
    expect(arrondiCentime(1_234_549)).toBe(123.45);
    expect(arrondiCentime(-50)).toBe(-0.01);
  });

  it("écran Dell P2726HE : achat 190,40, vente 249, éco-participation 2,13 € HT", () => {
    const c = calculerPrix({ prixAchatHT: 190.4, prixVenteHT: 249, tauxTva: 20, ecoParticipationHT: 2.13 });
    expect(c.ecoParticipationTTC).toBe(2.56); // 2,13 × 1,2 = 2,556
    expect(c.prixVenteTTC).toBe(301.36); // (249 + 2,13) × 1,2 = 301,356
    expect(c.marge).toBe(58.6); // l'éco-participation n'entre pas dans la marge
    expect(c.tauxMarque).toBe(23.53);
    expect(c.tauxMarge).toBe(30.78);
    expect(c.coefficient).toBe(1.308);
  });

  it("gère l'absence de prix et la TVA à 5,5 %", () => {
    expect(calculerPrix({ prixAchatHT: null, prixVenteHT: null, tauxTva: 20 })).toMatchObject({ prixVenteTTC: null, marge: null, coefficient: null });
    expect(calculerPrix({ prixVenteHT: 10, tauxTva: 5.5 }).prixVenteTTC).toBe(10.55);
    expect(calculerPrix({ prixAchatHT: 0, prixVenteHT: 10, tauxTva: 20 })).toMatchObject({ marge: 10, tauxMarge: null, coefficient: null });
  });

  it("calcule un prix de vente à partir d'un coefficient", () => {
    expect(prixDepuisCoefficient(140.25, 1.3)).toBe(182.33); // 182,325
    expect(prixDepuisCoefficient("17685,42", "1,15")).toBe(20338.23); // 20 338,233
  });
});
