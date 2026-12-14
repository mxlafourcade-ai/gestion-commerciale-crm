import { describe, expect, it } from "vitest";
import { calculerEcheance, categorieOperation, empreinteFacture, etatPaiement, solde } from "../src/domain/facturation.js";
import { numeroPiece, transitionPermise } from "../src/domain/pieces.js";

const jour = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

describe("facturation", () => {
  it("calcule l'échéance selon les conditions de paiement", () => {
    const f = new Date(2026, 11, 14, 12);
    expect(jour(calculerEcheance(f, "30 jours"))).toBe("2027-1-13");
    expect(jour(calculerEcheance(f, null))).toBe("2027-1-13");
    expect(jour(calculerEcheance(f, "À réception"))).toBe("2026-12-14");
    expect(jour(calculerEcheance(f, "45 jours fin de mois"))).toBe("2027-1-31");
    expect(jour(calculerEcheance(f, "30 jours fin de mois"))).toBe("2027-1-31");
    expect(jour(calculerEcheance(f, "90 jours"))).toBe("2027-2-12"); // plafonné à 60 jours
  });

  it("détermine la catégorie d'opération", () => {
    expect(categorieOperation(["STOCKE", "STOCKE"])).toBe("BIENS");
    expect(categorieOperation(["SERVICE", "GARANTIE", null])).toBe("SERVICES");
    expect(categorieOperation(["STOCKE", "LICENCE"])).toBe("MIXTE");
    expect(categorieOperation([])).toBe("SERVICES");
  });

  it("numérote factures et avoirs et bloque les transitions après validation", () => {
    expect(numeroPiece("FACTURE", 2026, 7)).toBe("FAC-2026-00007");
    expect(numeroPiece("AVOIR", 2026, 1)).toBe("AV-2026-00001");
    expect(transitionPermise("BROUILLON", "ANNULEE", "FACTURE")).toBe(true);
    expect(transitionPermise("BROUILLON", "ENVOYE", "FACTURE")).toBe(false);
    expect(transitionPermise("VALIDEE", "ANNULEE", "FACTURE")).toBe(false);
  });

  it("chaîne les empreintes et suit les soldes", () => {
    const a = empreinteFacture({ numero: "FAC-1", total: 10 }, null);
    expect(empreinteFacture({ total: 10, numero: "FAC-1" }, null)).toBe(a); // ordre des clés indifférent
    expect(empreinteFacture({ numero: "FAC-1", total: 10 }, "x")).not.toBe(a);
    expect(solde(689.83, [500, 189.83])).toBe(0);
    expect(solde(0.3, [0.1, 0.2])).toBe(0);
    expect(etatPaiement(100, [])).toBe("NON_PAYEE");
    expect(etatPaiement(100, [40])).toBe("PARTIELLE");
    expect(etatPaiement(100, [60, 40])).toBe("PAYEE");
  });
});
