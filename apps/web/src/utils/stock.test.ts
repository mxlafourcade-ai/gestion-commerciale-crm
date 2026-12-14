import { describe, expect, it } from "vitest";
import {
  ajouterSeries,
  decouperSeries,
  ecartInventaire,
  erreursLigne,
  erreursPreparation,
  garantieExpiree,
  preparationPartielle,
  quantiteLigne,
  quantiteProposee,
  quantiteSignee,
} from "./stock";

describe("numéros de série", () => {
  it("découpe une saisie collée (lignes, espaces, tabulations, points-virgules) et normalise", () => {
    expect(decouperSeries(" sn1\nSN2\r\n\tsn3 ; sn4,SN5  ")).toEqual(["SN1", "SN2", "SN3", "SN4", "SN5"]);
    expect(decouperSeries("   ")).toEqual([]);
  });

  it("ajoute un numéro scanné et refuse immédiatement les doublons", () => {
    let r = ajouterSeries([], "7xk2p94");
    expect(r).toEqual({ series: ["7XK2P94"], erreurs: [], ajoutees: ["7XK2P94"] });
    r = ajouterSeries(r.series, " 7XK2P94 ");
    expect(r.series).toEqual(["7XK2P94"]);
    expect(r.erreurs).toEqual(["7XK2P94 est déjà saisi."]);
  });

  it("refuse les doublons à l'intérieur d'un même collage", () => {
    const r = ajouterSeries(["A"], "B\nb\nC\nA");
    expect(r.series).toEqual(["A", "B", "C"]);
    expect(r.erreurs).toEqual(["B est déjà saisi.", "A est déjà saisi."]);
  });

  it("limite au nombre demandé et aux numéros en stock dans le dépôt", () => {
    const r = ajouterSeries(["SN1"], "SN2 SN9 SN3", { max: 2, disponibles: ["sn1", "SN2", "SN3"], ou: "le dépôt PRINCIPAL" });
    expect(r.series).toEqual(["SN1", "SN2"]);
    expect(r.erreurs).toEqual(["SN9 n'est pas en stock dans le dépôt PRINCIPAL.", "SN3 refusé : 2 numéros suffisent pour cette ligne."]);
  });
});

describe("garantie", () => {
  const maintenant = new Date(2026, 11, 14, 15, 30);
  it("est expirée quand la date de fin est passée", () => {
    expect(garantieExpiree(new Date(2026, 11, 13, 23), maintenant)).toBe(true);
    expect(garantieExpiree("2025-01-31T00:00:00", maintenant)).toBe(true);
  });
  it("couvre encore le dernier jour et les dates futures", () => {
    expect(garantieExpiree(new Date(2026, 11, 14, 0, 0), maintenant)).toBe(false);
    expect(garantieExpiree("2029-12-14T10:00:00", maintenant)).toBe(false);
  });
  it("sans date de fin, rien n'est expiré", () => {
    expect(garantieExpiree(null, maintenant)).toBe(false);
  });
});

describe("quantités", () => {
  it("propose la quantité demandée, limitée au stock du dépôt", () => {
    expect(quantiteProposee(4, 10)).toBe(4);
    expect(quantiteProposee(4, 2.5)).toBe(2.5);
    expect(quantiteProposee(4, 0)).toBe(0);
    expect(quantiteProposee(4, -1)).toBe(0);
    expect(quantiteProposee(4, undefined)).toBe(4);
  });

  it("la quantité d'un article suivi suit le nombre de numéros saisis", () => {
    expect(quantiteLigne({ code: "ECR", suiviSerie: true, quantite: "99", series: ["A", "B"] })).toBe(2);
    expect(quantiteLigne({ code: "CAB", suiviSerie: false, quantite: "2,5", series: [] })).toBe(2.5);
    expect(quantiteLigne({ code: "CAB", suiviSerie: false, quantite: "", series: [] })).toBe(0);
    expect(quantiteLigne({ code: "CAB", suiviSerie: false, quantite: "abc", series: [] })).toBe("invalide");
  });

  it("signale quantité manquante, dépassement de la demande et stock insuffisant", () => {
    expect(erreursLigne({ code: "CAB", suiviSerie: false, quantite: "", series: [] })).toEqual(["CAB : indiquez une quantité."]);
    expect(erreursLigne({ code: "ECR", suiviSerie: true, quantite: "", series: [] })).toEqual(["ECR : scannez ou saisissez au moins un numéro de série."]);
    expect(erreursLigne({ code: "CAB", suiviSerie: false, quantite: "5", series: [], demandee: 4, enStock: 3 })).toEqual([
      "CAB : 5 préparé(s) pour 4 demandé(s).",
      "CAB : stock insuffisant (3 en stock, 5 demandé(s)).",
    ]);
    expect(erreursLigne({ code: "CAB", suiviSerie: false, quantite: "1,2345", series: [] })).toEqual(["CAB : quantité invalide."]);
  });

  it("une préparation accepte des lignes à 0 mais pas toutes", () => {
    const ecran = { code: "ECR", suiviSerie: true, quantite: "", series: [] as string[], demandee: 2, enStock: 2 };
    const cable = { code: "CAB", suiviSerie: false, quantite: "4", series: [], demandee: 4, enStock: 9 };
    expect(erreursPreparation([ecran, cable])).toEqual([]);
    expect(preparationPartielle([ecran, cable])).toBe(true);
    expect(erreursPreparation([ecran, { ...cable, quantite: "0" }])).toEqual(["Indiquez au moins une quantité préparée."]);
    expect(preparationPartielle([{ ...ecran, series: ["A", "B"] }, cable])).toBe(false);
  });

  it("calcule et affiche l'écart d'inventaire", () => {
    expect(ecartInventaire(9, 10)).toBe(-1);
    expect(ecartInventaire(0.3, 0.1)).toBe(0.2);
    expect(quantiteSignee(-1)).toBe("−1");
    expect(quantiteSignee(2.5)).toBe("+2,5");
    expect(quantiteSignee(0)).toBe("0");
  });
});
