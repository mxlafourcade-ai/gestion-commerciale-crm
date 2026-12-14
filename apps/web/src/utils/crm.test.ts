import { describe, expect, it } from "vitest";
import {
  ajouterJoursOuvres,
  champsModifies,
  depuisSaisieDateHeure,
  echeanceDepuisTexte,
  echeanceTache,
  editionVersSynthese,
  syntheseVersEdition,
  enRupture,
  estEnRetard,
  etapeRdv,
  etatGarantie,
  formatDelai,
  formatDuree,
  formatPourcentage,
  grouperParEtape,
  jourLocal,
  libelleEtape,
  LIBELLES_ETAPE,
  normaliserSynthese,
  problemeOpportunite,
  prochaineHeurePleine,
  resumePropositions,
  sourceDepuisFichier,
  substitutionsUtiles,
  syntheseAEnvoyer,
  tachesAEnvoyer,
  tachesDepuisEtapes,
  texteVersListe,
  versSaisieDateHeure,
} from "./crm";

// Lundi 14 décembre 2026, 10 h (heure locale).
const LUNDI = new Date(2026, 11, 14, 10, 0);

describe("libellés", () => {
  it("étapes du pipeline en français", () => {
    expect(Object.values(LIBELLES_ETAPE)).toEqual(["Découverte", "Proposition", "Négociation", "Gagnée", "Perdue"]);
    expect(libelleEtape("NEGOCIATION")).toBe("Négociation");
    expect(libelleEtape("INCONNUE")).toBe("INCONNUE");
  });
});

describe("formats", () => {
  it("délai RDV → devis en heures puis en jours", () => {
    expect(formatDelai(null)).toBe("—");
    expect(formatDelai(0.4)).toBe("moins d'une heure");
    expect(formatDelai(5.4)).toBe("5 h");
    expect(formatDelai(47)).toBe("47 h");
    expect(formatDelai(60)).toBe("2,5 jours");
    expect(formatDelai(72)).toBe("3 jours");
  });

  it("pourcentages et durées", () => {
    expect(formatPourcentage(66.7)).toBe("66,7 %");
    expect(formatPourcentage(null)).toBe("—");
    expect(formatDuree(45)).toBe("45 min");
    expect(formatDuree(60)).toBe("1 h");
    expect(formatDuree(90)).toBe("1 h 30");
    expect(formatDuree(null)).toBe("");
  });

  it("aller-retour date et heure locale", () => {
    const iso = new Date(2026, 11, 15, 9, 30).toISOString();
    expect(versSaisieDateHeure(iso)).toBe("2026-12-15T09:30");
    expect(depuisSaisieDateHeure("2026-12-15T09:30")).toBe(iso);
    expect(depuisSaisieDateHeure("")).toBeNull();
    expect(echeanceTache("2027-01-15")).toBe(new Date(2027, 0, 15, 9, 0).toISOString());
    expect(echeanceTache("15/01/2027")).toBeNull();
    expect(versSaisieDateHeure(prochaineHeurePleine(new Date(2026, 11, 14, 10, 20)))).toBe("2026-12-14T11:00");
  });
});

describe("tâches de suivi depuis les prochaines étapes", () => {
  it("jours ouvrés : le week-end est reporté au lundi", () => {
    expect(jourLocal(ajouterJoursOuvres(new Date(2026, 11, 18), 1))).toBe("2026-12-21"); // vendredi + 1 → lundi
    expect(jourLocal(ajouterJoursOuvres(LUNDI, 7))).toBe("2026-12-21");
  });

  it("lit l'échéance dans le texte", () => {
    expect(echeanceDepuisTexte("Rappeler Claire le 15/01", LUNDI)).toBe("2027-01-15"); // date passée cette année → an prochain
    expect(echeanceDepuisTexte("Relance le 18/12", LUNDI)).toBe("2026-12-18");
    expect(echeanceDepuisTexte("Point le 03/02/2027", LUNDI)).toBe("2027-02-03");
    expect(echeanceDepuisTexte("Envoyer le devis demain", LUNDI)).toBe("2026-12-15");
    expect(echeanceDepuisTexte("Visite technique la semaine prochaine", LUNDI)).toBe("2026-12-21");
    expect(echeanceDepuisTexte("Envoyer le devis", LUNDI)).toBe("2026-12-21");
    expect(echeanceDepuisTexte("Version 31/02 du contrat", LUNDI)).toBe("2026-12-21"); // date impossible ignorée
  });

  it("pré-remplit les tâches sans doublons ni lignes vides, puis prépare l'envoi", () => {
    const t = tachesDepuisEtapes(["Envoyer le devis", "  ", "Rappeler Claire le 15/01", "envoyer le devis"], LUNDI);
    expect(t.map((x) => [x.objet, x.jour, x.choisie])).toEqual([
      ["Envoyer le devis", "2026-12-21", true],
      ["Rappeler Claire le 15/01", "2027-01-15", true],
    ]);
    t[0].choisie = false;
    expect(tachesAEnvoyer([...t, { cle: "x", objet: "  ", jour: "2027-01-01", choisie: true }])).toEqual([
      { objet: "Rappeler Claire le 15/01", date: new Date(2027, 0, 15, 9, 0).toISOString() },
    ]);
  });
});

describe("synthèse", () => {
  it("normalise une synthèse incomplète ou mal formée", () => {
    expect(normaliserSynthese(null)).toEqual({ contexte: "", besoins: [], contraintes: { budget: null, delai: null, existant: null }, decideurs: [], objections: [], prochainesEtapes: [] });
    const s = normaliserSynthese({ contexte: "Écrans", besoins: ["5 écrans", 3], contraintes: { delai: "fin janvier", budget: "" } });
    expect(s.besoins).toEqual(["5 écrans"]);
    expect(s.contraintes).toEqual({ budget: null, delai: "fin janvier", existant: null });
  });

  it("édite les listes comme du texte, une ligne par élément", () => {
    const s = normaliserSynthese({ contexte: "C", besoins: ["a", "b"], contraintes: { budget: "5 k€" }, prochainesEtapes: ["Envoyer le devis"] });
    const e = syntheseVersEdition(s);
    expect(e.besoins).toBe("a\nb");
    expect(e.delai).toBe("");
    e.besoins += "\n\n c ";
    e.delai = "fin janvier";
    expect(editionVersSynthese(e)).toEqual({ ...s, besoins: ["a", "b", "c"], contraintes: { budget: "5 k€", delai: "fin janvier", existant: null } });
  });

  it("nettoie la synthèse corrigée avant l'envoi", () => {
    expect(texteVersListe("a\n\n  b  \n")).toEqual(["a", "b"]);
    const s = syntheseAEnvoyer({ contexte: " x ", besoins: ["a", " "], contraintes: { budget: " ", delai: "janvier ", existant: null }, decideurs: [], objections: [], prochainesEtapes: ["b"] });
    expect(s).toEqual({ contexte: "x", besoins: ["a"], contraintes: { budget: null, delai: "janvier", existant: null }, decideurs: [], objections: [], prochainesEtapes: ["b"] });
  });
});

describe("lignes proposées", () => {
  it("rupture et substitutions utiles", () => {
    expect(enRupture({ disponible: 3, quantite: 5 })).toBe(true);
    expect(enRupture({ disponible: null, quantite: 5 })).toBe(false); // service
    const subs = [
      { id: "a", code: "A", designation: "A", disponible: 10 },
      { id: "b", code: "B", designation: "B", disponible: 2 },
    ];
    expect(substitutionsUtiles({ substitutions: subs, articleId: "x", quantite: 5 }).map((s) => s.id)).toEqual(["a"]);
    expect(substitutionsUtiles({ substitutions: subs, articleId: "a", quantite: 1 }).map((s) => s.id)).toEqual(["b"]);
    expect(substitutionsUtiles({ substitutions: null, articleId: null, quantite: 1 })).toEqual([]);
  });

  it("décompte des lignes", () => {
    expect(
      resumePropositions([
        { statut: "PROPOSEE", articleId: "a" },
        { statut: "ACCEPTEE", articleId: "a" },
        { statut: "MODIFIEE", articleId: "b" },
        { statut: "ACCEPTEE", articleId: null },
        { statut: "REJETEE", articleId: null },
      ]),
    ).toEqual({ total: 5, aDecider: 1, retenues: 2, rejetees: 1, sansArticle: 1 });
  });

  it("étape affichée selon la session", () => {
    expect(etapeRdv(null)).toBe("consentement");
    expect(etapeRdv({ statut: "EN_COURS" })).toBe("texte");
    expect(etapeRdv({ statut: "ANALYSEE" })).toBe("relecture");
    expect(etapeRdv({ statut: "VALIDEE" })).toBe("validee");
    expect(sourceDepuisFichier("Réunion.VTT")).toBe("TRANSCRIPTION_TEAMS");
    expect(sourceDepuisFichier("notes.txt")).toBe("TRANSCRIPTION_AUTRE");
  });
});

describe("opportunités et activités", () => {
  it("retard, regroupement par étape, motif de perte", () => {
    expect(estEnRetard({ faite: false, date: new Date(2026, 11, 13).toISOString() }, LUNDI)).toBe(true);
    expect(estEnRetard({ faite: true, date: new Date(2026, 11, 13).toISOString() }, LUNDI)).toBe(false);
    const g = grouperParEtape([
      { etape: "PROPOSITION", montantEstimeHT: 1000 },
      { etape: "PROPOSITION", montantEstimeHT: null },
      { etape: "GAGNEE", montantEstimeHT: 500 },
    ]);
    expect(g.map((x) => [x.etape, x.items.length, x.montantHT])).toEqual([
      ["DECOUVERTE", 0, 0],
      ["PROPOSITION", 2, 1000],
      ["NEGOCIATION", 0, 0],
      ["GAGNEE", 1, 500],
      ["PERDUE", 0, 0],
    ]);
    expect(problemeOpportunite({ tiersId: "c", titre: "x", etape: "PERDUE", motifPerte: " " })).toMatch(/motif/);
    expect(problemeOpportunite({ tiersId: "c", titre: "x", etape: "PERDUE", motifPerte: "Prix" })).toBeNull();
    expect(problemeOpportunite({ tiersId: "", titre: "x", etape: "DECOUVERTE", motifPerte: null })).toMatch(/client/);
  });

  it("n'envoie que les champs modifiés", () => {
    expect(champsModifies({ a: 1, b: "x", c: null }, { a: 1, b: "y", c: null })).toEqual({ b: "y" });
    expect(champsModifies({ a: 1 }, { a: 1 })).toEqual({});
  });

  it("garanties : expirée, sous 90 jours, en cours", () => {
    expect(etatGarantie(null, LUNDI)).toBeNull();
    expect(etatGarantie(new Date(2026, 11, 1).toISOString(), LUNDI)?.etat).toBe("expiree");
    expect(etatGarantie(new Date(2027, 1, 1).toISOString(), LUNDI)).toEqual({ etat: "bientot", jours: 49 });
    expect(etatGarantie(new Date(2028, 0, 1).toISOString(), LUNDI)?.etat).toBe("ok");
  });
});
