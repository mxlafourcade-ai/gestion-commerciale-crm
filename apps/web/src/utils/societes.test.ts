import { describe, expect, it } from "vitest";
import { droitPourPage } from "./droits";
import { basculerSociete, libellePartage, memesSocietes, normaliserCodeSociete, sourcesPossibles } from "./societes";

const it_ = { id: "a", code: "IT", raisonSociale: "LAFOURCADE IT", clientsDeId: null, catalogueDeId: null, stockDeId: null };
const gl = { id: "b", code: "GL", raisonSociale: "GROUPE LAFOURCADE", clientsDeId: null, catalogueDeId: "a", stockDeId: null };

describe("sociétés", () => {
  it("seules les sociétés qui ont leur propre référentiel peuvent le partager", () => {
    expect(sourcesPossibles([it_, gl], "catalogueDeId").map((s) => s.code)).toEqual(["IT"]);
    expect(sourcesPossibles([it_, gl], "clientsDeId").map((s) => s.code)).toEqual(["IT", "GL"]);
  });

  it("décrit le partage en français", () => {
    expect(libellePartage(gl, "catalogueDeId", [it_, gl])).toBe("Catalogue : partagé avec IT — LAFOURCADE IT");
    expect(libellePartage(gl, "clientsDeId", [it_, gl])).toBe("Clients : propres à cette société");
    expect(libellePartage(gl, "stockDeId", [it_, gl])).toBe("Stock : propre à cette société");
  });

  it("coche et décoche les sociétés autorisées dans l'ordre de la liste", () => {
    expect(basculerSociete(["b"], "a", true, ["a", "b"])).toEqual(["a", "b"]);
    expect(basculerSociete(["a", "b"], "a", false, ["a", "b"])).toEqual(["b"]);
    expect(memesSocietes(["a", "b"], ["b", "a"])).toBe(true);
    expect(memesSocietes(["a"], ["a", "b"])).toBe(false);
  });

  it("la page Sociétés est réservée à l'administration", () => {
    expect(droitPourPage("/parametres/societes")).toBe("administration");
  });

  it("normalise le code société", () => {
    expect(normaliserCodeSociete(" gl ")).toBe("GL");
    expect(normaliserCodeSociete("")).toBeNull();
    expect(normaliserCodeSociete("Société")).toBeNull();
  });
});
