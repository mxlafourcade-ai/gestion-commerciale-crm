import { describe, expect, it } from "vitest";
import type { Article } from "../types";
import {
  actionsDisponibles,
  calculerMarge,
  calculerTotaux,
  classerResultats,
  devisExpire,
  erreursLignes,
  ligneDepuisApi,
  ligneDepuisArticle,
  ligneVersApi,
  ligneVide,
  lireRechercheRapide,
  montantLigneCentimes,
  pieceModifiable,
  totauxSaisie,
} from "./pieces";

describe("calcul des pièces (identique à l'API)", () => {
  it("calcule une ligne avec remise et éco-participation", () => {
    expect(montantLigneCentimes({ type: "ARTICLE", quantite: 2, prixUnitaireHT: 249, remisePct: 5, tauxTva: 20, ecoParticipationHT: 2.13 })).toEqual({ produit: 47310n, eco: 426n });
    expect(montantLigneCentimes({ type: "ARTICLE", quantite: 3, prixUnitaireHT: 0.3333, tauxTva: 20 }).produit).toBe(100n);
    expect(montantLigneCentimes({ type: "ARTICLE", quantite: "1,5", prixUnitaireHT: 65, tauxTva: 20 }).produit).toBe(9750n);
    expect(() => montantLigneCentimes({ type: "ARTICLE", quantite: 1, prixUnitaireHT: 1, remisePct: 120, tauxTva: 20 })).toThrow();
  });

  it("ventile la TVA par taux sur la somme des bases", () => {
    const t = calculerTotaux([
      { type: "ARTICLE", quantite: 2, prixUnitaireHT: 249, remisePct: 5, tauxTva: 20, ecoParticipationHT: 2.13 },
      { type: "TEXTE", quantite: 0, prixUnitaireHT: 0, tauxTva: 20 },
      { type: "ARTICLE", quantite: 3, prixUnitaireHT: 0.335, tauxTva: 20 },
      { type: "ARTICLE", quantite: 1, prixUnitaireHT: 100, tauxTva: 5.5 },
    ]);
    expect(t.lignes).toEqual([477.36, 0, 1.01, 100]);
    expect(t.totalHT).toBe(578.37);
    expect(t.totalEco).toBe(4.26);
    expect(t.ventilationTva).toEqual([
      { taux: 20, baseHT: 478.37, montantTva: 95.67 },
      { taux: 5.5, baseHT: 100, montantTva: 5.5 },
    ]);
    expect(t.totalTVA).toBe(101.17);
    expect(t.totalTTC).toBe(679.54);
  });

  it("reste exact sur de gros montants", () => {
    const t = calculerTotaux([{ type: "ARTICLE", quantite: 1000, prixUnitaireHT: "17685,42", tauxTva: 20 }]);
    expect(t.totalHT).toBe(17685420);
    expect(t.totalTTC).toBe(21222504);
  });

  it("arrondit la TVA au centime, demi s'éloignant de zéro", () => {
    // 0,25 € à 10 % = 0,025 -> 0,03
    expect(calculerTotaux([{ type: "ARTICLE", quantite: 1, prixUnitaireHT: 0.25, tauxTva: 10 }]).totalTVA).toBe(0.03);
    // pièce vide
    expect(calculerTotaux([])).toEqual({ lignes: [], totalHT: 0, totalEco: 0, ventilationTva: [], totalTVA: 0, totalTTC: 0 });
  });

  it("calcule la marge sans l'éco-participation et compte les lignes sans prix d'achat", () => {
    const lignes = [
      { type: "ARTICLE" as const, quantite: 2, ecoParticipationHT: 2.13, prixAchatHT: 180 },
      { type: "ARTICLE" as const, quantite: 1, ecoParticipationHT: 0, prixAchatHT: null },
      { type: "TEXTE" as const, quantite: 0, ecoParticipationHT: 0, prixAchatHT: null },
    ];
    // base 477,36 − 4,26 = 473,10 ; coût 360 ; marge 113,10 ; taux 23,91 %
    expect(calculerMarge(lignes, [477.36, 50, 0])).toEqual({ montant: 113.1, tauxMarque: 23.91, lignesSansPrixAchat: 1 });
    expect(calculerMarge([], [])).toEqual({ montant: 0, tauxMarque: null, lignesSansPrixAchat: 0 });
  });
});

describe("saisie des lignes", () => {
  const article: Article = {
    id: "a1",
    code: "ART-00012",
    designation: "Écran HP 27 pouces",
    description: "Dalle IPS, garantie 3 ans",
    familleId: null,
    type: "STOCKE",
    marque: "HP",
    referenceFabricant: "P27-26HE",
    codeBarres: null,
    unite: "U",
    prixAchatHT: 180.5,
    prixVenteHT: 249,
    tauxTva: 20,
    ecoParticipationHT: 2.13,
    suiviSerie: false,
    garantieMois: null,
    dureeMois: null,
    actif: true,
    notes: null,
    origine: "MANUELLE",
    createdAt: "",
    updatedAt: "",
    calcul: { prixVenteTTC: null, ecoParticipationTTC: 0, marge: null, tauxMarque: null, tauxMarge: null, coefficient: null },
  };

  it("pré-remplit une ligne depuis le catalogue", () => {
    const l = ligneDepuisArticle(article, { quantite: 3 });
    expect(l).toMatchObject({ articleId: "a1", code: "ART-00012", designation: "Écran HP 27 pouces", quantite: "3", prixUnitaireHT: "249,00", ecoParticipationHT: "2,13", tauxTva: 20, prixAchatHT: 180.5 });
    expect(ligneDepuisArticle(article, { avecDescription: true }).designation).toBe("Écran HP 27 pouces\nDalle IPS, garantie 3 ans");
    expect(ligneVersApi(l)).toEqual({
      type: "ARTICLE",
      articleId: "a1",
      code: "ART-00012",
      designation: "Écran HP 27 pouces",
      quantite: 3,
      unite: "U",
      prixUnitaireHT: 249,
      remisePct: 0,
      tauxTva: 20,
      ecoParticipationHT: 2.13,
      prixAchatHT: 180.5,
    });
  });

  it("lit les nombres à la française et repère les saisies invalides", () => {
    const l = { ...ligneVide("ARTICLE", "Main d'œuvre"), quantite: "1,5", prixUnitaireHT: "65", remisePct: "10" };
    expect(ligneVersApi(l)).toMatchObject({ quantite: 1.5, prixUnitaireHT: 65, remisePct: 10, articleId: null, prixAchatHT: null });
    expect(erreursLignes([l])).toEqual([]);
    expect(erreursLignes([{ ...l, quantite: "abc", remisePct: "120" }, ligneVide("TEXTE")])).toEqual([
      "Ligne 1 : quantité invalide.",
      "Ligne 1 : remise invalide.",
      "Ligne 2 : désignation obligatoire.",
    ]);
  });

  it("une ligne de texte n'a pas de montant", () => {
    const t = { ...ligneVide("TEXTE", "Livraison sous 8 jours"), prixUnitaireHT: "99" };
    expect(ligneVersApi(t)).toMatchObject({ type: "TEXTE", quantite: 0, prixUnitaireHT: 0, articleId: null });
  });

  it("totaux en direct identiques à ceux de l'API", () => {
    const lignes = [
      { ...ligneDepuisArticle(article, { quantite: 2 }), remisePct: "5" },
      ligneVide("TEXTE", "Commentaire"),
      { ...ligneVide("ARTICLE", "Petit matériel"), quantite: "3", prixUnitaireHT: "0,335" },
      { ...ligneVide("ARTICLE", "Livre"), prixUnitaireHT: "100", tauxTva: 5.5 },
    ];
    const t = totauxSaisie(lignes);
    expect(t.totalHT).toBe(578.37);
    expect(t.totalTTC).toBe(679.54);
    expect(t.marge).toEqual({ montant: 112.1, tauxMarque: 23.69, lignesSansPrixAchat: 2 });
  });

  it("reprend une ligne enregistrée pour la modifier", () => {
    const l = ligneDepuisApi({ type: "ARTICLE", articleId: "a1", code: "X", designation: "D", quantite: 1.25, unite: "H", prixUnitaireHT: 65.5, remisePct: 0, tauxTva: 20, ecoParticipationHT: 0, prixAchatHT: null });
    expect(l).toMatchObject({ quantite: "1,25", prixUnitaireHT: "65,50", remisePct: "", ecoParticipationHT: "" });
  });
});

describe("recherche dans le catalogue", () => {
  it("lit la quantité en préfixe", () => {
    expect(lireRechercheRapide("3*p2726he")).toEqual({ quantite: 3, recherche: "p2726he" });
    expect(lireRechercheRapide(" 1,5 * main d'oeuvre ")).toEqual({ quantite: 1.5, recherche: "main d'oeuvre" });
    expect(lireRechercheRapide("p2726he")).toEqual({ quantite: 1, recherche: "p2726he" });
    expect(lireRechercheRapide("0*x")).toEqual({ quantite: 1, recherche: "0*x" });
  });

  it("place la référence exacte en premier", () => {
    const a = (code: string, referenceFabricant: string | null, designation: string) => ({ code, referenceFabricant, codeBarres: null, designation });
    const liste = [a("ART-1", "P2726HE-B", "Écran 27 bis"), a("ART-2", "XP2726HE", "Autre"), a("ART-3", "P27-26HE", "Écran 27")];
    expect(classerResultats(liste, "p2726he").map((x) => x.code)).toEqual(["ART-3", "ART-1", "ART-2"]);
    expect(classerResultats(liste, "")).toBe(liste);
  });
});

describe("statuts", () => {
  it("propose les actions valides selon le statut", () => {
    const libelles = (t: "DEVIS" | "COMMANDE", s: Parameters<typeof actionsDisponibles>[1]) => actionsDisponibles(t, s).map((a) => a.libelle);
    expect(libelles("DEVIS", "BROUILLON")).toEqual(["Marquer envoyé", "Transformer en commande", "Refusé", "Annuler"]);
    expect(libelles("DEVIS", "ENVOYE")).toEqual(["Repasser en brouillon", "Transformer en commande", "Refusé", "Annuler"]);
    expect(libelles("DEVIS", "REFUSE")).toEqual(["Repasser en brouillon"]);
    expect(libelles("DEVIS", "ACCEPTE")).toEqual([]);
    expect(libelles("COMMANDE", "EN_COURS")).toEqual(["Annuler"]);
    expect(libelles("COMMANDE", "PREPAREE")).toEqual(["Marquer livrée"]);
    expect(libelles("COMMANDE", "LIVREE")).toEqual([]);
    expect(pieceModifiable("ACCEPTE")).toBe(false);
    expect(pieceModifiable("EN_COURS")).toBe(true);
  });

  it("signale un devis expiré", () => {
    const maintenant = new Date(2026, 11, 14, 10);
    const devis = { type: "DEVIS" as const, statut: "ENVOYE" as const, dateValidite: new Date(2026, 11, 13, 12).toISOString() };
    expect(devisExpire(devis, maintenant)).toBe(true);
    expect(devisExpire({ ...devis, dateValidite: new Date(2026, 11, 14, 0).toISOString() }, maintenant)).toBe(false);
    expect(devisExpire({ ...devis, statut: "ACCEPTE" }, maintenant)).toBe(false);
    expect(devisExpire({ ...devis, type: "COMMANDE" }, maintenant)).toBe(false);
    expect(devisExpire({ ...devis, dateValidite: null }, maintenant)).toBe(false);
  });
});
