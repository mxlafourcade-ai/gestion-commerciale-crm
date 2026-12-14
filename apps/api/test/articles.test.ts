import { describe, expect, it } from "vitest";
import { chercherDoublons, codeBarresValide, normaliserReference, prochainCode, ressemblance } from "../src/domain/articles.js";

describe("règles du catalogue", () => {
  it("normalise les références fabricant", () => {
    expect(normaliserReference(" p2726-he ")).toBe("P2726HE");
    expect(normaliserReference("DELL.P27/26 HE")).toBe("DELLP2726HE");
    expect(normaliserReference("")).toBeNull();
    expect(normaliserReference(null)).toBeNull();
  });

  it("valide les codes-barres EAN", () => {
    expect(codeBarresValide("4006381333931")).toBe(true);
    expect(codeBarresValide("4006381333932")).toBe(false);
    expect(codeBarresValide("96385074")).toBe(true); // EAN-8
    expect(codeBarresValide("12345")).toBe(false);
  });

  it("numérote les articles par famille", () => {
    expect(prochainCode("ECR", [])).toBe("ECR-0001");
    expect(prochainCode("ECR", ["ECR-0001", "ECR-0007", "PC-0099", "ECR-X"])).toBe("ECR-0008");
    expect(prochainCode(null, ["ART-0002"])).toBe("ART-0003");
  });

  it("repère les doublons par référence, code-barres ou désignation proche", () => {
    const existants = [
      { id: "1", code: "ECR-0001", designation: "Écran Dell Pro 27 hub USB-C P2726HE", referenceNormalisee: "P2726HE", codeBarres: null },
      { id: "2", code: "IMP-0001", designation: "Imprimante étiquettes Zebra ZD421t", referenceNormalisee: "ZD421T", codeBarres: "4006381333931" },
      { id: "3", code: "ECR-0002", designation: "Écran Dell Pro 27 P2726H", referenceNormalisee: "P2726H", codeBarres: null },
    ];
    expect(chercherDoublons({ referenceFabricant: "p2726-he" }, existants).map((d) => [d.id, d.motif])).toEqual([["1", "reference"]]);
    expect(chercherDoublons({ codeBarres: "4006381333931" }, existants)[0]).toMatchObject({ id: "2", motif: "codeBarres" });
    expect(chercherDoublons({ designation: "Ecran DELL Pro 27 hub USB-C P2726HE" }, existants).map((d) => d.id)).toContain("1");
    expect(chercherDoublons({ referenceFabricant: "T360", designation: "Serveur Dell PowerEdge T360" }, existants)).toEqual([]);
    expect(ressemblance("", "abc")).toBe(0);
  });
});
