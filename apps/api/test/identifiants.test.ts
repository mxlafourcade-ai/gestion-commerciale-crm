import { describe, expect, it } from "vitest";
import { normaliserSiren, sirenValide, tvaCoherente, tvaDepuisSiren } from "../src/domain/identifiants.js";

describe("SIREN", () => {
  it("accepte des SIREN réels", () => {
    expect(sirenValide("627220254")).toBe(true); // SFP
    expect(sirenValide("493318869")).toBe(true); // Holding Lafourcade
    expect(sirenValide("931866081")).toBe(true);
  });
  it("refuse une clé fausse ou une mauvaise longueur", () => {
    expect(sirenValide("627220255")).toBe(false);
    expect(sirenValide("12345678")).toBe(false);
    expect(sirenValide("abcdefghi")).toBe(false);
  });
  it("normalise les espaces et les nombres", () => {
    expect(normaliserSiren("627 220 254")).toBe("627220254");
    expect(normaliserSiren(627220254)).toBe("627220254");
    expect(normaliserSiren("")).toBeNull();
  });
});

describe("TVA intracommunautaire", () => {
  it("calcule la clé depuis le SIREN", () => {
    expect(tvaDepuisSiren("627220254")).toBe("FR66627220254");
    expect(tvaDepuisSiren("404833048")).toBe("FR83404833048");
  });
  it("tolère espaces et minuscules", () => {
    expect(tvaCoherente("fr 66 627220254", "627220254")).toBe(true);
    expect(tvaCoherente("FR00627220254", "627220254")).toBe(false);
  });
});
