import { describe, expect, it } from "vitest";
import { ALPHABET_PROVISOIRE, genererMotDePasse, problemeMotDePasse } from "./motDePasse";

describe("règles de mot de passe", () => {
  it("12 caractères au moins", () => {
    expect(problemeMotDePasse("court-1", "paul")).toMatch(/12 caractères/);
    expect(problemeMotDePasse("assez-long-1", "paul")).toBeNull();
  });
  it("pas uniquement des lettres (accents compris)", () => {
    expect(problemeMotDePasse("ÉtéÀLaMontagne", "paul")).toMatch(/chiffre ou un signe/);
    expect(problemeMotDePasse("ÉtéÀLaMontagne!", "paul")).toBeNull();
  });
  it("ne contient pas l'identifiant, quelle que soit la casse", () => {
    expect(problemeMotDePasse("Monmotdepasse-PAUL", "paul")).toMatch(/identifiant/);
    expect(problemeMotDePasse("Monmotdepasse-PAUL", "")).toBeNull();
  });
  it("pas trop long", () => {
    expect(problemeMotDePasse("a1".repeat(101), "x")).toMatch(/trop long/);
  });
});

describe("générateur de mot de passe provisoire", () => {
  it("produit trois groupes de 4 caractères sans ambiguïté, conformes aux règles", () => {
    for (let i = 0; i < 200; i++) {
      const mdp = genererMotDePasse("thibaud");
      expect(mdp).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
      expect(mdp).not.toMatch(/[01ilo]/);
      expect(mdp).toMatch(/\d/);
      expect(problemeMotDePasse(mdp, "thibaud")).toBeNull();
    }
  });

  it("utilise la source d'aléa fournie et rejette les tirages biaisés", () => {
    const tirages = [0xffffffff, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 23, 24, 25];
    let i = 0;
    const alea = (t: Uint32Array<ArrayBuffer>) => {
      t[0] = tirages[i++ % tirages.length];
      return t;
    };
    const mdp = genererMotDePasse("", alea);
    // 1er essai « abcd-efgh-jkmn » sans chiffre : refait. 0xffffffff (au-delà de la limite sans biais) est rejeté.
    expect(mdp).toBe("234a-bcde-fghj");
    expect(ALPHABET_PROVISOIRE[23]).toBe("2");
  });

  it("deux tirages successifs diffèrent", () => {
    expect(genererMotDePasse()).not.toBe(genererMotDePasse());
  });
});
