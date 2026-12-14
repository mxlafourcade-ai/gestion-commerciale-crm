import { describe, expect, it } from "vitest";
import { coutMoyenPondere, finGarantie, normaliserSerie, resteAPreparer, verifierSeries } from "../src/domain/stock.js";

describe("règles du stock", () => {
  it("normalise et contrôle les numéros de série", () => {
    expect(normaliserSerie(" 7xk2p94 ")).toBe("7XK2P94");
    expect(verifierSeries(2, ["a1", " b2"], true)).toEqual({ ok: true, series: ["A1", "B2"] });
    expect(verifierSeries(2, ["a1"], true)).toMatchObject({ ok: false, message: "2 numéro(s) de série attendu(s), 1 saisi(s)." });
    expect(verifierSeries(2, ["a1", "A1 "], true)).toMatchObject({ ok: false, message: "Numéro de série saisi deux fois : A1." });
    expect(verifierSeries(1.5, [], true)).toMatchObject({ ok: false });
    expect(verifierSeries(3, [], false)).toEqual({ ok: true, series: [] });
    expect(verifierSeries(1, ["X"], false)).toMatchObject({ ok: false });
  });

  it("calcule la fin de garantie", () => {
    expect(finGarantie(new Date(2026, 11, 14), 36)).toEqual(new Date(2029, 11, 14));
    expect(finGarantie(new Date(2027, 0, 31), 1)).toEqual(new Date(2027, 1, 28));
    expect(finGarantie(new Date(2027, 0, 31), null)).toBeNull();
  });

  it("calcule le coût moyen pondéré et le reste à préparer", () => {
    expect(coutMoyenPondere([{ quantite: 2, prixUnitaireHT: 190.4 }, { quantite: 1, prixUnitaireHT: 200 }, { quantite: -1, prixUnitaireHT: null }, { quantite: 5, prixUnitaireHT: null }])).toBe(193.6);
    expect(coutMoyenPondere([])).toBeNull();
    expect(resteAPreparer(5, [2, 1.5])).toBe(1.5);
    expect(resteAPreparer(2, [3])).toBe(0);
  });
});
