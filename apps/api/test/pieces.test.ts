import { describe, expect, it } from "vitest";
import { calculerTotaux, montantLigneCentimes, numeroPiece, pieceModifiable, transitionPermise } from "../src/domain/pieces.js";

describe("pièces de vente", () => {
  it("numérote par type et par année", () => {
    expect(numeroPiece("DEVIS", 2026, 1)).toBe("DEV-2026-00001");
    expect(numeroPiece("COMMANDE", 2027, 123)).toBe("CMD-2027-00123");
  });

  it("calcule une ligne avec remise et éco-participation", () => {
    // 2 écrans à 249 € remisés de 5 % = 473,10 ; éco 2 × 2,13 = 4,26
    expect(montantLigneCentimes({ type: "ARTICLE", quantite: 2, prixUnitaireHT: 249, remisePct: 5, tauxTva: 20, ecoParticipationHT: 2.13 })).toEqual({ produit: 47310n, eco: 426n });
    // arrondi au centime : 3 × 0,3333 = 0,9999 -> 1,00
    expect(montantLigneCentimes({ type: "ARTICLE", quantite: 3, prixUnitaireHT: 0.3333, tauxTva: 20 }).produit).toBe(100n);
    // quantité décimale (heures) : 1,5 h × 65 € = 97,50
    expect(montantLigneCentimes({ type: "ARTICLE", quantite: "1,5", prixUnitaireHT: 65, tauxTva: 20 }).produit).toBe(9750n);
    expect(() => montantLigneCentimes({ type: "ARTICLE", quantite: 1, prixUnitaireHT: 1, remisePct: 120, tauxTva: 20 })).toThrow();
  });

  it("ventile la TVA par taux sur la somme des bases", () => {
    const t = calculerTotaux([
      { type: "ARTICLE", quantite: 2, prixUnitaireHT: 249, remisePct: 5, tauxTva: 20, ecoParticipationHT: 2.13 },
      { type: "TEXTE", quantite: 0, prixUnitaireHT: 0, tauxTva: 20 },
      { type: "ARTICLE", quantite: 3, prixUnitaireHT: 0.335, tauxTva: 20 }, // 1,005 -> 1,01
      { type: "ARTICLE", quantite: 1, prixUnitaireHT: 100, tauxTva: 5.5 },
    ]);
    expect(t.lignes).toEqual([477.36, 0, 1.01, 100]);
    expect(t.totalHT).toBe(578.37);
    expect(t.totalEco).toBe(4.26);
    expect(t.ventilationTva).toEqual([
      { taux: 20, baseHT: 478.37, montantTva: 95.67 }, // 95,674
      { taux: 5.5, baseHT: 100, montantTva: 5.5 },
    ]);
    expect(t.totalTVA).toBe(101.17);
    expect(t.totalTTC).toBe(679.54);
  });

  it("reste exact sur de gros montants", () => {
    const t = calculerTotaux([{ type: "ARTICLE", quantite: 1000, prixUnitaireHT: "17685,42", tauxTva: 20 }]);
    expect(t.totalHT).toBe(17685420);
    expect(t.totalTTC).toBe(21222504);
  });

  it("encadre les changements de statut", () => {
    expect(transitionPermise("BROUILLON", "ENVOYE")).toBe(true);
    expect(transitionPermise("ACCEPTE", "BROUILLON")).toBe(false);
    expect(transitionPermise("EN_COURS", "LIVREE")).toBe(false);
    expect(pieceModifiable("ENVOYE")).toBe(true);
    expect(pieceModifiable("ACCEPTE")).toBe(false);
    expect(pieceModifiable("PREPAREE")).toBe(false);
  });
});
