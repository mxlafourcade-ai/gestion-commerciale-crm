import { describe, expect, it } from "vitest";
import { problemePartage, resoudreSources } from "../src/societes.js";

const societe = (id: string, partage: Partial<{ clientsDeId: string; catalogueDeId: string; stockDeId: string }> = {}) => ({
  id,
  code: id.toUpperCase(),
  clientsDeId: partage.clientsDeId ?? null,
  catalogueDeId: partage.catalogueDeId ?? null,
  stockDeId: partage.stockDeId ?? null,
});

describe("sources des référentiels", () => {
  it("une société sans partage utilise les siens", () => {
    expect(resoudreSources(societe("a"))).toEqual({ idClients: "a", idCatalogue: "a", idStock: "a" });
  });

  it("une société qui emprunte utilise ceux de sa source, référentiel par référentiel", () => {
    expect(resoudreSources(societe("b", { catalogueDeId: "a" }))).toEqual({ idClients: "b", idCatalogue: "a", idStock: "b" });
    expect(resoudreSources(societe("c", { clientsDeId: "a", stockDeId: "b" }))).toEqual({ idClients: "a", idCatalogue: "c", idStock: "b" });
  });
});

describe("règles de partage à la création", () => {
  const societes = [societe("a"), societe("b", { catalogueDeId: "a" })];

  it("accepte une source qui a son propre référentiel", () => {
    expect(problemePartage({ catalogueDeId: "a", clientsDeId: "b", stockDeId: null }, societes)).toBeNull();
    expect(problemePartage({}, societes)).toBeNull();
  });

  it("refuse une source qui emprunte elle-même ce référentiel (pas de chaîne)", () => {
    expect(problemePartage({ catalogueDeId: "b" }, societes)).toMatch(/B emprunte déjà le référentiel catalogue/);
  });

  it("refuse une société inconnue", () => {
    expect(problemePartage({ stockDeId: "z" }, societes)).toMatch(/introuvable/);
  });
});
