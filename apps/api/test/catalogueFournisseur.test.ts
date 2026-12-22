import { describe, expect, it } from "vitest";
import { adresseDuDomaine, lireSite, referenceVue, retenirArticles, type ArticleLu } from "../src/domain/catalogueFournisseur.js";
import { texteConsulte } from "../src/ia/explorationCatalogue.js";

const article = (reference: string, plus: Partial<ArticleLu> = {}): ArticleLu => ({
  designation: `Article ${reference}`, description: null, marque: "Dell", referenceFabricant: reference, referenceFournisseur: null,
  familleCode: "ECR", type: "STOCKE", suiviSerie: true, garantieMois: 36, dureeMois: null, urlSource: "https://www.dell.com/fr-fr/p", ...plus,
});

describe("site du fournisseur", () => {
  it("complète l'adresse saisie et en tire le domaine", () => {
    expect(lireSite(" dell.com/fr-fr ")).toEqual({ url: "https://dell.com/fr-fr", domaine: "dell.com" });
    expect(lireSite("http://WWW.Dell.com/")).toEqual({ url: "https://www.dell.com", domaine: "dell.com" });
  });
  it.each(["", "dell", "mon site.fr", "127.0.0.1", "http://localhost:3000", "ftp://dell.com", "https://a:b@dell.com", "serveur.local"])("refuse « %s »", (s) => {
    expect(lireSite(s)).toBeNull();
  });
  it("ne prend pas un domaine voisin pour celui du fournisseur", () => {
    expect(adresseDuDomaine("https://www.dell.com/x", "dell.com")).toBe(true);
    expect(adresseDuDomaine("https://fauxdell.com/x", "dell.com")).toBe(false);
    expect(adresseDuDomaine("https://dell.com.pirate.net/", "dell.com")).toBe(false);
    expect(adresseDuDomaine("javascript:alert(1)", "dell.com")).toBe(false);
  });
});

describe("contrôle des références", () => {
  it("retrouve la référence malgré les séparateurs, mais sur un mot entier", () => {
    expect(referenceVue("P2726HE", "Écran Dell - p2726-he 27 pouces")).toBe(true);
    expect(referenceVue("P2726H", "Écran Dell P2726HE")).toBe(false);
    expect(referenceVue("210-BRQX", "réf. 210BRQX.")).toBe(true);
    expect(referenceVue("C++(1)", "C++(1) vendu")).toBe(true);
    expect(referenceVue("U1", "U1")).toBe(false); // trop court pour prouver quoi que ce soit
  });
  it("écarte doublons et lignes sans référence, borne les valeurs et signale les références non retrouvées", () => {
    const r = retenirArticles(
      [article("P2726HE"), article("p2726 he"), article(" - "), article("DEJA-1"), article("INVENTE9", { familleCode: "XXX", garantieMois: 9999, urlSource: "https://ailleurs.fr" })],
      { domaine: "dell.com", sources: "Écran P2726HE", dejaVues: new Set(["DEJA1"]), familles: new Set(["ECR", "PC"]), familleGamme: "PC" },
    );
    expect(r.map((a) => [a.referenceNormalisee, a.fiable, a.familleCode, a.garantieMois, a.urlSource])).toEqual([
      ["P2726HE", true, "ECR", 36, "https://www.dell.com/fr-fr/p"],
      ["INVENTE9", false, "PC", null, null],
    ]);
  });
  it("retient le texte des pages et les titres de recherche réellement consultés", () => {
    const texte = texteConsulte([
      { type: "text", text: "INVENTE9" },
      { type: "web_search_tool_result", tool_use_id: "a", content: [{ type: "web_search_result", title: "Écran P2726HE", url: "https://www.dell.com/a", encrypted_content: "", page_age: null }] },
      { type: "web_search_tool_result", tool_use_id: "b", content: { type: "web_search_tool_result_error", error_code: "unavailable" } },
      { type: "web_fetch_tool_result", tool_use_id: "c", content: { type: "web_fetch_result", url: "https://www.dell.com/b", retrieved_at: null, content: { type: "document", title: "Écrans", citations: null, source: { type: "text", media_type: "text/plain", data: "E2726H" } } } },
    ] as never);
    expect(texte).toContain("P2726HE");
    expect(texte).toContain("E2726H");
    expect(texte).not.toContain("INVENTE9");
  });
});
