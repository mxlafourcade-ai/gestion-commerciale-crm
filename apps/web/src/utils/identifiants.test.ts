import { describe, expect, it } from "vitest";
import { aideSiren, normaliserSiren, sirenValide, tvaDepuisSiren } from "./identifiants";

describe("sirenValide", () => {
  it("accepte des SIREN réels", () => {
    expect(sirenValide("552100554")).toBe(true); // Peugeot
    expect(sirenValide("542051180")).toBe(true); // TotalEnergies SE
    expect(sirenValide("732829320")).toBe(true);
  });

  it("refuse une clé de Luhn fausse", () => {
    expect(sirenValide("552100555")).toBe(false);
    expect(sirenValide("123456789")).toBe(false);
  });

  it("refuse une longueur différente de 9 ou des caractères non numériques", () => {
    expect(sirenValide("55210055")).toBe(false);
    expect(sirenValide("5521005540")).toBe(false);
    expect(sirenValide("55210055A")).toBe(false);
    expect(sirenValide("")).toBe(false);
  });
});

describe("normaliserSiren", () => {
  it("retire espaces et séparateurs", () => {
    expect(normaliserSiren("552 100 554")).toBe("552100554");
    expect(normaliserSiren("552.100.554")).toBe("552100554");
  });
  it("renvoie null pour une valeur vide", () => {
    expect(normaliserSiren("")).toBeNull();
    expect(normaliserSiren("  ")).toBeNull();
    expect(normaliserSiren(null)).toBeNull();
    expect(normaliserSiren(undefined)).toBeNull();
  });
});

describe("tvaDepuisSiren", () => {
  it("calcule le numéro de TVA intracommunautaire", () => {
    // N° de TVA publié de TotalEnergies SE
    expect(tvaDepuisSiren("542051180")).toBe("FR59542051180");
    expect(tvaDepuisSiren("552100554")).toBe("FR96552100554");
  });
});

describe("aideSiren", () => {
  it("ne dit rien pour un champ vide ou un SIREN valide", () => {
    expect(aideSiren("")).toBeNull();
    expect(aideSiren("552 100 554")).toBeNull();
  });
  it("signale une longueur incorrecte, une clé fausse ou des lettres", () => {
    expect(aideSiren("5521")).toMatch(/9 chiffres/);
    expect(aideSiren("552100555")).toMatch(/Clé de contrôle/);
    expect(aideSiren("55210055A4")).toMatch(/que des chiffres/);
  });
});
