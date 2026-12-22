import { describe, expect, it } from "vitest";
import { aDroit, basculerDroit, droitPourPage, droitsConformesAuRole, droitsDuRole, resumeDroits } from "./droits";

const ROLES = {
  ADMINISTRATEUR: { droits: ["clients", "catalogue", "ventes", "facturation", "stock", "comptabilite", "administration"] },
  COMMERCIAL: { droits: ["clients", "catalogue", "ventes"] },
  LECTURE: { droits: [] },
};

describe("droits", () => {
  it("aDroit : connecté et droit présent", () => {
    expect(aDroit({ droits: ["ventes"] }, "ventes")).toBe(true);
    expect(aDroit({ droits: ["ventes"] }, "stock")).toBe(false);
    expect(aDroit(null, "ventes")).toBe(false);
    expect(aDroit({ droits: [] }, null)).toBe(true);
    expect(aDroit(null, null)).toBe(false);
  });

  it("droit nécessaire pour ouvrir une page", () => {
    expect(droitPourPage("/utilisateurs")).toBe("administration");
    expect(droitPourPage("/crm/opportunites/nouvelle")).toBe("ventes");
    expect(droitPourPage("/crm/activites/nouvelle")).toBe("ventes");
    expect(droitPourPage("/crm")).toBeNull();
    expect(droitPourPage("/crm/opportunites/123")).toBeNull();
    expect(droitPourPage("/parametres/societe")).toBe("administration");
    expect(droitPourPage("/comptabilite")).toBe("comptabilite");
    expect(droitPourPage("/comptabilite/parametres/")).toBe("comptabilite");
    expect(droitPourPage("/clients/nouveau")).toBe("clients");
    expect(droitPourPage("/clients/import")).toBe("clients");
    expect(droitPourPage("/articles/assistant")).toBe("catalogue");
    expect(droitPourPage("/articles/fournisseur/abc")).toBe("catalogue");
    expect(droitPourPage("/factures/nouvelle")).toBe("ventes");
    expect(droitPourPage("/stock/reception")).toBe("stock");
    expect(droitPourPage("/stock/inventaire")).toBe("stock");
    // Consultation ouverte à tous
    expect(droitPourPage("/clients")).toBeNull();
    expect(droitPourPage("/clients/123")).toBeNull();
    expect(droitPourPage("/stock")).toBeNull();
    expect(droitPourPage("/stock/series")).toBeNull();
    expect(droitPourPage("/factures/abc")).toBeNull();
    // Chacun relie son propre compte Microsoft 365 et consulte son agenda
    expect(droitPourPage("/parametres/microsoft")).toBeNull();
    expect(droitPourPage("/crm/agenda")).toBeNull();
  });

  it("le rôle pré-coche ses droits dans l'ordre d'affichage", () => {
    expect(droitsDuRole(ROLES, "COMMERCIAL")).toEqual(["clients", "catalogue", "ventes"]);
    expect(droitsDuRole(ROLES, "INCONNU")).toEqual([]);
    expect(droitsConformesAuRole(ROLES, "COMMERCIAL", ["ventes", "clients", "catalogue"])).toBe(true);
    expect(droitsConformesAuRole(ROLES, "COMMERCIAL", ["ventes", "clients"])).toBe(false);
    expect(droitsConformesAuRole(ROLES, "COMMERCIAL", ["ventes", "clients", "catalogue", "stock"])).toBe(false);
    expect(droitsConformesAuRole(ROLES, "LECTURE", [])).toBe(true);
  });

  it("cocher / décocher un droit", () => {
    expect(basculerDroit(["ventes"], "clients", true)).toEqual(["clients", "ventes"]);
    expect(basculerDroit(["clients", "ventes"], "clients", false)).toEqual(["ventes"]);
    expect(basculerDroit(["clients"], "clients", true)).toEqual(["clients"]);
  });

  it("résumé lisible des droits", () => {
    expect(resumeDroits(["comptabilite", "clients"])).toBe("Clients, Comptabilité");
    expect(resumeDroits([])).toBe("consultation seule");
  });
});
