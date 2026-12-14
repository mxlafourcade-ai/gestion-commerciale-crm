import { describe, expect, it } from "vitest";
import type { LignePiece } from "../types";
import {
  calculerEcheance,
  controlerRepartition,
  demandeAvoir,
  etatFacturation,
  factureEnRetard,
  joursDeRetard,
  libelleOrigine,
  libelleSuite,
  montantImputation,
  plusAnciennesDabord,
  repartirMontant,
  selectionInitiale,
  totalRestant,
} from "./facturation";
import { actionsDisponibles, commandeFacturable } from "./pieces";

const maintenant = new Date(2026, 11, 14, 10); // 14/12/2026 10 h
const facture = { type: "FACTURE" as const, statut: "VALIDEE" as const, totalTTC: 689.83, solde: 689.83, dateEcheance: new Date(2026, 11, 14, 12).toISOString() };

describe("état de paiement des factures", () => {
  it("à payer, partiellement payée, payée", () => {
    expect(etatFacturation(facture, maintenant)).toBe("A_PAYER");
    expect(etatFacturation({ ...facture, solde: 189.83 }, maintenant)).toBe("PARTIELLE");
    expect(etatFacturation({ ...facture, solde: 0 }, maintenant)).toBe("PAYEE");
    expect(etatFacturation({ ...facture, statut: "BROUILLON", solde: undefined }, maintenant)).toBe("BROUILLON");
    expect(etatFacturation({ ...facture, statut: "ANNULEE", solde: undefined }, maintenant)).toBe("ANNULEE");
  });

  it("en retard dès le lendemain de l'échéance, s'il reste un montant dû", () => {
    // Échéance aujourd'hui (facture « à réception » validée ce jour) : pas encore en retard.
    expect(factureEnRetard(facture, maintenant)).toBe(false);
    const hier = { ...facture, dateEcheance: new Date(2026, 11, 13, 23, 30).toISOString() };
    expect(factureEnRetard(hier, maintenant)).toBe(true);
    expect(etatFacturation(hier, maintenant)).toBe("EN_RETARD");
    expect(etatFacturation({ ...hier, solde: 100 }, maintenant)).toBe("EN_RETARD"); // partiellement payée mais en retard
    expect(joursDeRetard({ ...hier, dateEcheance: new Date(2026, 10, 30, 12).toISOString() }, maintenant)).toBe(14);
    // Soldée, brouillon ou avoir : jamais en retard.
    expect(factureEnRetard({ ...hier, solde: 0 }, maintenant)).toBe(false);
    expect(factureEnRetard({ ...hier, statut: "BROUILLON" }, maintenant)).toBe(false);
    expect(factureEnRetard({ ...hier, type: "AVOIR" }, maintenant)).toBe(false);
    expect(factureEnRetard({ ...hier, dateEcheance: null }, maintenant)).toBe(false);
  });

  it("avoirs : à rembourser puis remboursé", () => {
    const avoir = { type: "AVOIR" as const, statut: "VALIDEE" as const, totalTTC: 286.42, solde: 96.59, dateEcheance: null };
    expect(etatFacturation(avoir, maintenant)).toBe("A_REMBOURSER");
    expect(etatFacturation({ ...avoir, solde: 0 }, maintenant)).toBe("REMBOURSE");
  });

  it("additionne les restes dus au centime près", () => {
    expect(totalRestant([{ solde: 0.1 }, { solde: 0.2 }, { solde: undefined }, { solde: 0 }, { solde: 189.83 }])).toBe(190.13);
    expect(totalRestant([])).toBe(0);
  });
});

describe("répartition d'un encaissement", () => {
  const factures = [
    { id: "b", numero: "FAC-2026-00002", date: "2026-11-20T10:00:00.000Z", solde: 120 },
    { id: "a", numero: "FAC-2026-00001", date: "2026-10-05T10:00:00.000Z", solde: 689.83 },
    { id: "c", numero: "FAC-2026-00003", date: "2026-11-20T10:00:00.000Z", solde: 0.3 },
  ];

  it("classe les factures de la plus ancienne à la plus récente", () => {
    expect(plusAnciennesDabord(factures).map((f) => f.id)).toEqual(["a", "b", "c"]);
  });

  it("affecte aux plus anciennes d'abord, sans dépasser leur reste dû", () => {
    const triees = plusAnciennesDabord(factures);
    expect(repartirMontant(70000, triees)).toEqual({ affectations: { a: 68983, b: 1017, c: 0 }, nonAffecte: 0 });
    expect(repartirMontant(81013, triees)).toEqual({ affectations: { a: 68983, b: 12000, c: 30 }, nonAffecte: 0 });
    expect(repartirMontant(90000, triees)).toEqual({ affectations: { a: 68983, b: 12000, c: 30 }, nonAffecte: 8987 });
    expect(repartirMontant(0, triees).affectations).toEqual({ a: 0, b: 0, c: 0 });
  });

  it("reste exact sur les centimes (0,1 + 0,2)", () => {
    const r = repartirMontant(30, [
      { id: "x", solde: 0.1 },
      { id: "y", solde: 0.2 },
    ]);
    expect(r).toEqual({ affectations: { x: 10, y: 20 }, nonAffecte: 0 });
  });

  it("n'autorise l'enregistrement que si le montant est entièrement affecté", () => {
    const erreurs = (montant: string, p: ReturnType<typeof parts>) => controlerRepartition(montant, p).erreurs.map((e) => e.replace(/[\u00a0\u202f]/g, " "));
    const parts = (a: string, b: string) => [
      { numero: "FAC-1", solde: 689.83, saisie: a },
      { numero: "FAC-2", solde: 120, saisie: b },
    ];
    expect(controlerRepartition("700", parts("689,83", "10,17"))).toEqual({ montant: 70000, affecte: 70000, reste: 0, erreurs: [] });
    expect(erreurs("700", parts("600", ""))).toEqual(["Il reste 100,00 € à affecter."]);
    expect(erreurs("700", parts("689,83", "20"))).toEqual(["Vous avez affecté 9,83 € de trop."]);
    expect(erreurs("700", parts("700", ""))[0]).toMatch(/^FAC-1 : 700,00 € affectés pour un reste dû de 689,83 €/);
    expect(controlerRepartition("", parts("", "")).erreurs).toEqual(["Indiquez le montant reçu."]);
    expect(controlerRepartition("12,345", parts("", "")).erreurs).toEqual(["Montant reçu invalide (deux décimales au plus)."]);
    expect(controlerRepartition("50", parts("abc", "")).erreurs).toContain("FAC-1 : montant invalide.");
    expect(controlerRepartition("50", parts("", "")).erreurs).toEqual(["Affectez le montant à au moins une facture."]);
  });
});

describe("avoirs", () => {
  const ligne = (id: string, type: "ARTICLE" | "TEXTE", quantite: number, prixUnitaireHT: number, extra: Partial<LignePiece> = {}): LignePiece => ({
    id,
    ordre: 1,
    type,
    designation: `Ligne ${id}`,
    quantite,
    prixUnitaireHT,
    remisePct: 0,
    tauxTva: 20,
    ecoParticipationHT: 0,
    montantHT: 0,
    ...extra,
  });
  const lignes = [ligne("e", "ARTICLE", 2, 249, { remisePct: 5, ecoParticipationHT: 2.13 }), ligne("t", "TEXTE", 0, 0), ligne("i", "ARTICLE", 1.5, 65)];

  it("ne propose que les lignes d'article, non cochées, à leur quantité facturée", () => {
    expect(selectionInitiale(lignes)).toEqual([
      { ligneId: "e", choisie: false, quantite: "2" },
      { ligneId: "i", choisie: false, quantite: "1,5" },
    ]);
  });

  it("toute la facture : aucune ligne envoyée, montant total", () => {
    expect(demandeAvoir(lignes, selectionInitiale(lignes), true)).toEqual({ erreurs: [], totalTTC: 689.83 });
  });

  it("lignes choisies avec la quantité à créditer (montant identique à l'API)", () => {
    const sel = selectionInitiale(lignes).map((s) => (s.ligneId === "e" ? { ...s, choisie: true, quantite: "1" } : s));
    expect(demandeAvoir(lignes, sel, false)).toEqual({ lignes: [{ ligneId: "e", quantite: 1 }], erreurs: [], totalTTC: 286.42 });
  });

  it("refuse une quantité supérieure à la quantité facturée, nulle, ou aucune ligne cochée", () => {
    const sel = selectionInitiale(lignes);
    expect(demandeAvoir(lignes, sel, false).erreurs).toEqual(["Cochez au moins une ligne à créditer."]);
    expect(demandeAvoir(lignes, [{ ligneId: "e", choisie: true, quantite: "3" }], false).erreurs).toEqual(["« Ligne e » : 3 à créditer pour 2 facturé(s)."]);
    expect(demandeAvoir(lignes, [{ ligneId: "e", choisie: true, quantite: "0" }], false).erreurs).toEqual(["« Ligne e » : quantité invalide."]);
    expect(demandeAvoir(lignes, [{ ligneId: "i", choisie: true, quantite: "1,5" }], false).erreurs).toEqual([]);
  });

  it("propose d'imputer le plus petit des deux restes", () => {
    expect(montantImputation(286.42, 189.83)).toBe(189.83);
    expect(montantImputation(96.59, 500)).toBe(96.59);
    expect(montantImputation(0, 10)).toBe(0);
  });
});

describe("échéance annoncée d'un brouillon (même règle que l'API)", () => {
  const d = new Date(2026, 11, 14, 10);
  it("à réception, 30 jours, 45 jours fin de mois, plafond de 60 jours", () => {
    expect(calculerEcheance(d, "À réception")).toEqual(d);
    expect(calculerEcheance(d, null).getDate()).toBe(new Date(d.getTime() + 30 * 86400_000).getDate());
    const fdm = calculerEcheance(d, "45 jours fin de mois");
    expect([fdm.getFullYear(), fdm.getMonth(), fdm.getDate()]).toEqual([2027, 0, 31]);
    expect(calculerEcheance(d, "90 jours").getTime()).toBe(d.getTime() + 60 * 86400_000);
  });
});

describe("actions et liens des factures", () => {
  it("un brouillon se valide ou s'abandonne ; une facture validée n'a plus d'action de statut", () => {
    expect(actionsDisponibles("FACTURE", "BROUILLON").map((a) => a.libelle)).toEqual(["Valider la facture", "Abandonner le brouillon"]);
    expect(actionsDisponibles("AVOIR", "BROUILLON").map((a) => a.libelle)).toEqual(["Valider l'avoir", "Abandonner le brouillon"]);
    expect(actionsDisponibles("FACTURE", "VALIDEE")).toEqual([]);
    expect(actionsDisponibles("FACTURE", "ANNULEE")).toEqual([]);
  });

  it("une commande se facture une seule fois (sauf si la facture a été abandonnée)", () => {
    expect(commandeFacturable("EN_COURS", [])).toBe(true);
    expect(commandeFacturable("LIVREE", [])).toBe(true);
    expect(commandeFacturable("ANNULEE", [])).toBe(false);
    expect(commandeFacturable("PREPAREE", [{ type: "FACTURE", statut: "BROUILLON" }])).toBe(false);
    expect(commandeFacturable("PREPAREE", [{ type: "FACTURE", statut: "ANNULEE" }])).toBe(true);
  });

  it("libellés des liens entre pièces", () => {
    expect(libelleOrigine("COMMANDE", "DEVIS")).toBe("Issue du devis");
    expect(libelleOrigine("FACTURE", "COMMANDE")).toBe("Issue de la commande");
    expect(libelleOrigine("AVOIR", "FACTURE")).toBe("Avoir sur la facture");
    expect(libelleSuite("DEVIS", "COMMANDE")).toBe("Transformé en commande");
    expect(libelleSuite("COMMANDE", "FACTURE")).toBe("Facturée");
    expect(libelleSuite("FACTURE", "AVOIR")).toBe("Avoir");
  });
});
