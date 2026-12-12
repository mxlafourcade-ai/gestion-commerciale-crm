import { describe, expect, it } from "vitest";
import { empreinte, verifierChaine, type EntreeAudit } from "../src/audit.js";

function chaine(n: number) {
  const out: (EntreeAudit & { empreinte: string; precedente: string | null })[] = [];
  let prec: string | null = null;
  for (let i = 0; i < n; i++) {
    const e: EntreeAudit = { horodatage: `2027-01-0${i + 1}T00:00:00.000Z`, utilisateur: "u", action: "creation", objet: "Tiers", objetId: String(i), apres: { i } };
    const h = empreinte(e, prec);
    out.push({ ...e, empreinte: h, precedente: prec });
    prec = h;
  }
  return out;
}

describe("journal d'audit chaîné", () => {
  it("valide une chaîne intacte", () => expect(verifierChaine(chaine(5))).toBe(-1));
  it("détecte une entrée modifiée", () => {
    const c = chaine(5);
    c[2] = { ...c[2]!, apres: { i: 99 } };
    expect(verifierChaine(c)).toBe(2);
  });
  it("détecte une entrée supprimée", () => {
    const c = chaine(5);
    c.splice(1, 1);
    expect(verifierChaine(c)).toBe(1);
  });
});
