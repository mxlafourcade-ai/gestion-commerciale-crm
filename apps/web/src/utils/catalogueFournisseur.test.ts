import { describe, expect, it } from "vitest";
import type { GammeCatalogue, LigneCatalogue } from "../types";
import { avancement, bilanCreation, codeFournisseur, gammesParDefaut, lignesParDefaut } from "./catalogueFournisseur";

const gamme = (id: string, statut: GammeCatalogue["statut"], nbLignes = 0) => ({ id, statut, nbLignes }) as GammeCatalogue;

describe("catalogue fournisseur", () => {
  it("propose un code à partir du nom, sans doublon", () => {
    expect(codeFournisseur("Dell SAS")).toBe("FRN-DELL");
    expect(codeFournisseur("Dell", ["frn-dell", "FRN-DELL2"])).toBe("FRN-DELL3");
    expect(codeFournisseur("Électro Dépôt France")).toBe("FRN-ELECTRODEPOT");
    expect(codeFournisseur("SAS")).toBe("FRN-FOURNISSEUR");
  });
  it("coche les gammes non lues et les articles sûrs à créer", () => {
    expect(gammesParDefaut([gamme("a", "NON_LUE"), gamme("b", "LUE"), gamme("c", "ECHEC")])).toEqual(["a", "c"]);
    const l = (id: string, statut: string, fiable: boolean) => ({ id, statut, fiable }) as LigneCatalogue;
    expect(lignesParDefaut([l("1", "PROPOSEE", true), l("2", "PROPOSEE", false), l("3", "CREEE", true)])).toEqual(["1"]);
  });
  it("résume l'avancement et le bilan", () => {
    expect(avancement([gamme("a", "LUE", 12), gamme("b", "EN_COURS", 1), gamme("c", "NON_LUE")])).toBe("1 gamme sur 2 · 13 articles trouvés");
    expect(bilanCreation({ crees: 40, rattaches: 2 })).toBe("40 articles créés, 2 déjà au catalogue rattachés au fournisseur.");
    expect(bilanCreation({ crees: 0, rattaches: 0 })).toMatch(/Rien à créer/);
  });
});
