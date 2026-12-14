import { describe, expect, it } from "vitest";
import { arrondiCentime, calculerPrix, coefficient, euros, lireNombre, pourcentage, prixDepuisCoefficient, versSaisie, versUnites } from "./prix";

describe("calcul des prix d'un article", () => {
  it("calcule l'exemple de l'écran Dell (éco-participation soumise à TVA, hors marge)", () => {
    const c = calculerPrix({ prixAchatHT: 190.4, prixVenteHT: 249, tauxTva: 20, ecoParticipationHT: 2.13 });
    expect(c).toEqual({
      prixVenteTTC: 301.36,
      ecoParticipationTTC: 2.56,
      marge: 58.6,
      tauxMarque: 23.53,
      tauxMarge: 30.78,
      coefficient: 1.308,
    });
  });

  it("accepte les montants saisis à la française", () => {
    const c = calculerPrix({ prixAchatHT: "190,40", prixVenteHT: "249", tauxTva: "5,5", ecoParticipationHT: "0" });
    expect(c.prixVenteTTC).toBe(262.7); // 249 × 1,055 = 262,695 -> 262,70
    expect(c.marge).toBe(58.6);
  });

  it("laisse vides les indicateurs sans prix", () => {
    const sansVente = calculerPrix({ prixAchatHT: 100, prixVenteHT: null, tauxTva: 20 });
    expect(sansVente).toEqual({ prixVenteTTC: null, ecoParticipationTTC: 0, marge: null, tauxMarque: null, tauxMarge: null, coefficient: null });
    const sansAchat = calculerPrix({ prixAchatHT: null, prixVenteHT: 10, tauxTva: 0 });
    expect(sansAchat.prixVenteTTC).toBe(10);
    expect(sansAchat.marge).toBeNull();
    expect(sansAchat.coefficient).toBeNull();
  });

  it("ne divise pas par zéro", () => {
    const c = calculerPrix({ prixAchatHT: 0, prixVenteHT: 0, tauxTva: 20 });
    expect(c.marge).toBe(0);
    expect(c.tauxMarque).toBeNull();
    expect(c.tauxMarge).toBeNull();
    expect(c.coefficient).toBeNull();
  });

  it("arrondit au centime en s'éloignant de zéro et évite les erreurs des flottants", () => {
    expect(arrondiCentime(versUnites("0,125"))).toBe(0.13);
    expect(arrondiCentime(versUnites("-0,125"))).toBe(-0.13);
    expect(arrondiCentime(versUnites("1,005"))).toBe(1.01); // 1.005 en flottant donnerait 1,00
    expect(calculerPrix({ prixVenteHT: 0.1, tauxTva: 20, ecoParticipationHT: 0.2 }).prixVenteTTC).toBe(0.36);
  });

  it("applique un coefficient au prix d'achat", () => {
    expect(prixDepuisCoefficient(190.4, "1,308")).toBe(249.04);
    expect(prixDepuisCoefficient("100", 1.35)).toBe(135);
    expect(prixDepuisCoefficient("33,3333", 1.5)).toBe(50);
  });

  it("rejette un montant illisible", () => {
    expect(() => versUnites("12a")).toThrow("Montant invalide");
  });
});

describe("saisie et affichage des montants", () => {
  it("lit les nombres saisis à la française", () => {
    expect(lireNombre("190,40")).toBe(190.4);
    expect(lireNombre(" 1 234,5 ")).toBe(1234.5);
    expect(lireNombre("1 234,56")).toBe(1234.56);
    expect(lireNombre("249.00")).toBe(249);
    expect(lireNombre("")).toBeNull();
    expect(lireNombre("abc")).toBe("invalide");
    expect(lireNombre("-3")).toBe("invalide");
    expect(lireNombre("1,234")).toBe("invalide");
    expect(lireNombre("1,2345", 4)).toBe(1.2345);
  });

  it("formate en français", () => {
    expect(euros(301.36).replace(/\s/g, " ")).toBe("301,36 €");
    expect(euros(190.4567, true).replace(/\s/g, " ")).toBe("190,4567 €");
    expect(euros(null)).toBe("—");
    expect(pourcentage(23.53)).toBe("23,53 %");
    expect(coefficient(1.3)).toBe("1,300");
    expect(versSaisie(190.4)).toBe("190,40");
    expect(versSaisie(1234.5678)).toBe("1234,5678");
    expect(versSaisie(null)).toBe("");
  });
});
