import { describe, expect, it } from "vitest";
import { ecrituresPiece, ecrituresReglement, encoderWindows, euros, fichierFEC, fichierSage, libelleEcriture, type Parametres, type PieceComptable } from "../src/domain/comptabilite.js";

const p: Parametres = {
  journalVentes: "VT", libelleJournalVentes: "Ventes", compteCollectifClients: "411000",
  comptesVente: { STOCKE: "707000", SERVICE: "706000", LIBRE: "707000" }, compteEcoParticipation: "707100",
  comptesTva: { "20": "445712", "5.5": "445710" },
  tresorerie: { VIREMENT: { journal: "BQ", libelleJournal: "Banque", compte: "512000" } },
};
const ligne = (o: Partial<PieceComptable["lignes"][number]>) => ({ type: "ARTICLE" as const, quantite: 1, prixUnitaireHT: 0, remisePct: 0, tauxTva: 20, ecoParticipationHT: 0, typeArticle: "STOCKE", compteFamille: null, ...o });
const facture: PieceComptable = {
  type: "FACTURE", numero: "FAC-2026-00001", date: new Date("2026-12-14T22:30:00Z"), dateEcheance: new Date("2027-01-31T11:00:00Z"),
  clientNom: "SOCIETE FORMAGE PLASTIQUE", compteTiers: "CL00003",
  lignes: [
    ligne({ quantite: 2, prixUnitaireHT: 249, remisePct: 5, ecoParticipationHT: 2.13 }),
    ligne({ quantite: 1.5, prixUnitaireHT: 65, typeArticle: "SERVICE" }),
    ligne({ type: "TEXTE", typeArticle: null }),
    ligne({ prixUnitaireHT: 10, typeArticle: "SERVICE", compteFamille: "706500", tauxTva: 5.5 }),
  ],
};

describe("écritures comptables", () => {
  it("ventile une facture : client au débit TTC, produits par compte et TVA par taux au crédit", () => {
    const e = ecrituresPiece(facture, p);
    const vue = e.map((x) => [x.compte, x.compteTiers, euros(x.debit), euros(x.credit)]);
    expect(vue).toEqual([
      ["411000", "CL00003", "700,38", "0,00"],
      ["706000", null, "0,00", "97,50"],
      ["706500", null, "0,00", "10,00"],
      ["707000", null, "0,00", "473,10"],
      ["707100", null, "0,00", "4,26"],
      ["445712", null, "0,00", "114,97"],
      ["445710", null, "0,00", "0,55"],
    ]);
    expect(e[0].echeance).toEqual(facture.dateEcheance);
    expect(e.every((x) => x.journal === "VT" && x.numero === "FAC-2026-00001")).toBe(true);
  });

  it("inverse le sens pour un avoir", () => {
    const e = ecrituresPiece({ ...facture, type: "AVOIR", numero: "AV-2026-00001" }, p);
    expect(euros(e[0].credit)).toBe("700,38");
    expect(e.slice(1).every((x) => x.credit === 0n)).toBe(true);
  });

  it("refuse un taux de TVA sans compte", () => {
    expect(() => ecrituresPiece({ ...facture, lignes: [ligne({ prixUnitaireHT: 10, tauxTva: 10 })] }, p)).toThrow(/taux de 10 %/);
  });

  it("encaissement : banque au débit, client au crédit ; compensation sans écriture", () => {
    const r = { id: "ab12cd34-0000-0000-0000-000000000000", sens: "ENCAISSEMENT" as const, mode: "VIREMENT", date: new Date("2026-12-20T10:00:00Z"), montant: 700.38, clientNom: "SFP", compteTiers: "CL00003", reference: "VIR 123", pieces: ["FAC-2026-00001"] };
    const e = ecrituresReglement(r, p);
    expect(e.map((x) => [x.journal, x.compte, x.compteTiers, euros(x.debit), euros(x.credit)])).toEqual([
      ["BQ", "512000", null, "700,38", "0,00"],
      ["BQ", "411000", "CL00003", "0,00", "700,38"],
    ]);
    expect(e[0].numero).toBe("REG-AB12CD34");
    expect(ecrituresReglement({ ...r, sens: "REMBOURSEMENT" }, p)[0].credit).toBe(70038n);
    expect(ecrituresReglement({ ...r, sens: "COMPENSATION", mode: "COMPENSATION" }, p)).toEqual([]);
    expect(() => ecrituresReglement({ ...r, mode: "CHEQUE" }, p)).toThrow(/CHEQUE/);
  });

  it("formate les montants et les libellés", () => {
    expect(euros(123450n)).toBe("1234,50");
    expect(euros(5n)).toBe("0,05");
    expect(euros(-150n)).toBe("-1,50");
    expect(libelleEcriture("FAC-2026-00001", "UNE RAISON SOCIALE TRÈS LONGUE QUI DÉPASSE")).toHaveLength(35);
  });

  it("produit un FEC à 18 colonnes, dates à l'heure de Paris", () => {
    const f = fichierFEC(ecrituresPiece(facture, p), new Date("2026-12-31T10:00:00Z")).split("\r\n");
    expect(f[0].split("\t")).toHaveLength(18);
    const l = f[1].split("\t");
    expect(l).toHaveLength(18);
    expect(l.slice(0, 5)).toEqual(["VT", "Ventes", "FAC-2026-00001", "20261214", "411000"]); // 22 h 30 UTC = 23 h 30 à Paris
    expect(l[11]).toBe("700,38");
    expect(l[15]).toBe("20261231");
  });

  it("produit un fichier Sage au point-virgule, sans point-virgule parasite", () => {
    const f = fichierSage(ecrituresPiece({ ...facture, clientNom: "DUPONT; FILS" }, p)).split("\r\n");
    expect(f[1]).toBe("VT;14122026;FAC-2026-00001;FAC-2026-00001;411000;CL00003;FAC-2026-00001 DUPONT  FILS;31012027;700,38;");
    expect(f[1].split(";")).toHaveLength(10);
  });

  it("encode en ISO-8859-1 pour Windows", () => {
    expect([...encoderWindows("é€’")]).toEqual([0xe9, 0x45, 0x55, 0x52, 0x27]);
  });
});
