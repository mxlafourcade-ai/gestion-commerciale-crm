import { describe, expect, it } from "vitest";
import { compteTiersValide, compteValide, dateFr, grouperParPiece, journalValide, moisPrecedent, nomFichierTelecharge, problemePeriode, totauxEcritures } from "./comptabilite";

describe("période par défaut", () => {
  it("mois précédent complet", () => {
    expect(moisPrecedent(new Date(2026, 11, 14))).toEqual({ du: "2026-11-01", au: "2026-11-30" });
    expect(moisPrecedent(new Date(2026, 2, 31))).toEqual({ du: "2026-02-01", au: "2026-02-28" });
    expect(moisPrecedent(new Date(2028, 2, 1))).toEqual({ du: "2028-02-01", au: "2028-02-29" });
  });
  it("en janvier : décembre de l'année précédente", () => {
    expect(moisPrecedent(new Date(2027, 0, 5))).toEqual({ du: "2026-12-01", au: "2026-12-31" });
  });
  it("contrôle de la période saisie", () => {
    expect(problemePeriode("2026-11-01", "2026-11-30")).toBeNull();
    expect(problemePeriode("2026-11-01", "2026-11-01")).toBeNull();
    expect(problemePeriode("2026-12-01", "2026-11-30")).toMatch(/précéder/);
    expect(problemePeriode("", "2026-11-30")).toMatch(/Indiquez/);
  });
  it("date au format français sans décalage de fuseau", () => {
    expect(dateFr("2026-11-01T00:00:00.000Z")).toBe("01/11/2026");
    expect(dateFr(null)).toBe("—");
  });
});

const e = (journal: string, numero: string, debit: number, credit: number) => ({ journal, numero, date: "2026-11-03T00:00:00.000Z", compte: "411000", compteTiers: null, libelle: "x", debit, credit });

describe("écritures", () => {
  it("regroupe par pièce dans l'ordre, avec équilibre au centime", () => {
    const g = grouperParPiece([e("VT", "FA-1", 120, 0), e("VT", "FA-1", 0, 100), e("BQ", "REG-1", 120, 0), e("VT", "FA-1", 0, 20), e("BQ", "REG-1", 0, 120)]);
    expect(g.map((x) => x.numero)).toEqual(["FA-1", "REG-1"]);
    expect(g[0]).toMatchObject({ debit: 120, credit: 120, equilibre: true });
    expect(g[0].ecritures).toHaveLength(3);
  });
  it("même n° dans deux journaux = deux pièces", () => {
    expect(grouperParPiece([e("VT", "1", 1, 0), e("BQ", "1", 0, 1)])).toHaveLength(2);
  });
  it("totaux sans erreur d'arrondi flottant", () => {
    const t = totauxEcritures([e("VT", "1", 0.1, 0), e("VT", "1", 0.2, 0), e("VT", "1", 0, 0.3)]);
    expect(t).toEqual({ debit: 0.3, credit: 0.3, equilibre: true });
    expect(totauxEcritures([e("VT", "1", 10, 0), e("VT", "1", 0, 9.99)]).equilibre).toBe(false);
  });
});

describe("téléchargement et saisie", () => {
  it("lit le nom de fichier de Content-Disposition", () => {
    expect(nomFichierTelecharge('attachment; filename="123456789FEC20261130.txt"', "x.txt")).toBe("123456789FEC20261130.txt");
    expect(nomFichierTelecharge("attachment; filename*=UTF-8''EXP-2026-00001%20sage.txt", "x.txt")).toBe("EXP-2026-00001 sage.txt");
    expect(nomFichierTelecharge(null, "x.txt")).toBe("x.txt");
    expect(nomFichierTelecharge("attachment", "x.txt")).toBe("x.txt");
  });
  it("formats de comptes et journaux", () => {
    expect(compteValide("706100")).toBe(true);
    expect(compteValide("70")).toBe(false);
    expect(compteValide("706 100")).toBe(false);
    expect(journalValide("VT")).toBe(true);
    expect(journalValide("ventes")).toBe(false);
    expect(compteTiersValide("")).toBe(true);
    expect(compteTiersValide("CDUPONT")).toBe(true);
    expect(compteTiersValide("c-dupont")).toBe(false);
  });
});
