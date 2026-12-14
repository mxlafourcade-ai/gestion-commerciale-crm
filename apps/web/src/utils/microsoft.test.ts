import { describe, expect, it } from "vitest";
import type { EvenementOutlook } from "../types";
import {
  activiteDepuisEvenement,
  diagnosticMicrosoft,
  domaineEmail,
  dureeMinutesEvenement,
  grouperParJour,
  normaliserLienTeams,
  periodeAgenda,
  rapprocherParticipants,
  resultatLiaison,
  type ClientRapprochable,
} from "./microsoft";

describe("messages Microsoft 365", () => {
  it("renvoie vers les paramètres si le compte n'est pas relié", () => {
    const d = diagnosticMicrosoft(409, "Votre compte Microsoft 365 n'est pas relié", "teams");
    expect(d.versParametres).toBe(true);
    expect(d.titre).toMatch(/pas relié/);
  });
  it("distingue le refus du client", () => {
    expect(diagnosticMicrosoft(409, "Le client a refusé l'enregistrement : la transcription ne peut pas être utilisée.", "teams").versParametres).toBe(false);
  });
  it("explique une transcription pas encore disponible", () => {
    const d = diagnosticMicrosoft(404, "Aucune transcription pour cette réunion.", "teams");
    expect(d.titre).toMatch(/pas encore disponible/);
    expect(d.detail).toMatch(/quelques minutes/);
    expect(d.detail).toMatch(/\.vtt/);
  });
  it("explique un refus d'accès, une configuration absente, une panne", () => {
    expect(diagnosticMicrosoft(403, "Accès refusé.", "teams").detail).toMatch(/organisateur/);
    expect(diagnosticMicrosoft(503, "x", "outlook").detail).toMatch(/MICROSOFT-365\.md/);
    expect(diagnosticMicrosoft(0, "x", "agenda").titre).toMatch(/injoignable/);
    expect(diagnosticMicrosoft(502, "Microsoft 365 a répondu 500", "agenda").titre).toMatch(/agenda/);
  });
  it("lit le résultat de la liaison", () => {
    expect(resultatLiaison(null)).toBeNull();
    expect(resultatLiaison("ok")).toEqual({ succes: true, message: "Votre compte Microsoft 365 est relié." });
    expect(resultatLiaison("Liaison annulée.")).toEqual({ succes: false, message: "Liaison annulée." });
    expect(resultatLiaison("")).toEqual({ succes: false, message: "La liaison n'a pas abouti." });
  });
});

describe("lien Teams collé", () => {
  const lien = "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d";
  it("accepte un lien Teams, même entouré d'espaces", () => {
    expect(normaliserLienTeams(`  ${lien}\n`)).toBe(lien);
    expect(normaliserLienTeams("https://teams.microsoft.com/meet/123456789?p=abc")).toBe("https://teams.microsoft.com/meet/123456789?p=abc");
  });
  it("retire l'enveloppe Safe Links d'Outlook", () => {
    expect(normaliserLienTeams(`https://eur02.safelinks.protection.outlook.com/?url=${encodeURIComponent(lien)}&data=05`)).toBe(lien);
  });
  it("refuse ce qui n'est pas un lien Teams", () => {
    expect(normaliserLienTeams("")).toBeNull();
    expect(normaliserLienTeams("réunion de lundi")).toBeNull();
    expect(normaliserLienTeams("https://exemple.fr/teams.microsoft.com")).toBeNull();
    expect(normaliserLienTeams("http://teams.microsoft.com/l/meetup-join/x")).toBeNull();
    expect(normaliserLienTeams("https://teams.microsoft.com.pirate.fr/x")).toBeNull();
  });
});

describe("agenda", () => {
  it("couvre 7 jours passés et 14 jours à venir, journées entières", () => {
    const { du, au } = periodeAgenda(new Date(2026, 11, 14, 15, 30));
    expect(du).toEqual(new Date(2026, 11, 7, 0, 0, 0, 0));
    expect(au).toEqual(new Date(2026, 11, 28, 23, 59, 59, 999));
  });
  it("calcule la durée en minutes, dans les limites de l'API", () => {
    expect(dureeMinutesEvenement("2026-12-15T09:00:00Z", "2026-12-15T10:30:00Z")).toBe(90);
    expect(dureeMinutesEvenement("2026-12-15T09:00:00Z", "2026-12-15T09:00:29Z")).toBe(0);
    expect(dureeMinutesEvenement("2026-12-15T09:00:00Z", "2026-12-17T09:00:00Z")).toBe(1440);
    expect(dureeMinutesEvenement("2026-12-15T10:00:00Z", "2026-12-15T09:00:00Z")).toBe(0);
  });
  const evt = (e: Partial<EvenementOutlook>): EvenementOutlook => ({
    id: "evt-1",
    objet: "Point projet écrans",
    debut: "2026-12-15T09:00:00.000Z",
    fin: "2026-12-15T10:00:00.000Z",
    lieu: "Salle Alpha",
    teamsJoinUrl: null,
    participants: [],
    lienOutlook: null,
    activiteId: null,
    ...e,
  });
  it("prépare la création du RDV", () => {
    expect(activiteDepuisEvenement(evt({}), "t1", null)).toEqual({
      type: "RDV",
      tiersId: "t1",
      contactId: null,
      objet: "Point projet écrans",
      date: "2026-12-15T09:00:00.000Z",
      dureeMinutes: 60,
      lieu: "Salle Alpha",
      outlookEventId: "evt-1",
      teamsJoinUrl: null,
    });
    const teams = activiteDepuisEvenement(evt({ teamsJoinUrl: "https://teams.microsoft.com/l/meetup-join/abc", lieu: "Réunion Microsoft Teams", objet: "  " }), "t1", "c1");
    expect(teams).toMatchObject({ lieu: "Teams", objet: "Rendez-vous", contactId: "c1", teamsJoinUrl: "https://teams.microsoft.com/l/meetup-join/abc" });
    expect(activiteDepuisEvenement(evt({ lieu: "", objet: null }), "t1", null)).toMatchObject({ lieu: null, objet: "Rendez-vous" });
    expect(activiteDepuisEvenement(evt({ objet: "x".repeat(300) }), "t1", null).objet).toHaveLength(200);
  });
  it("regroupe par jour", () => {
    const g = grouperParJour([evt({ id: "b", debut: "2026-12-16T09:00:00Z" }), evt({ id: "a", debut: "2026-12-15T13:00:00Z" }), evt({ id: "c", debut: "2026-12-16T08:00:00Z" })]);
    expect(g.map((x) => x.evenements.map((e) => e.id))).toEqual([["a"], ["c", "b"]]);
  });
});

describe("rapprochement des participants avec les clients", () => {
  const clients: ClientRapprochable[] = [
    { id: "sfp", raisonSociale: "SFP", emailFacturation: "compta@sfp.fr", contacts: [{ id: "claire", nom: "Claire Dubois", email: "Claire.Dubois@sfp.fr" }] },
    { id: "abc", raisonSociale: "ABC Conseil", emailFacturation: null, contacts: [{ id: "marc", nom: "Marc", email: "marc@abc-conseil.com" }, { id: "perso", nom: "Léa", email: "lea.martin@gmail.com" }] },
    { id: "xyz", raisonSociale: "XYZ", emailFacturation: "factures@xyz.fr", contacts: [] },
    { id: "xyz2", raisonSociale: "XYZ Services", emailFacturation: null, contacts: [{ id: "z", nom: "Zoé", email: "zoe@xyz.fr" }] },
    { id: "groupe", raisonSociale: "Notre filiale", emailFacturation: "compta@groupe-lafourcade.com", contacts: [] },
  ];
  const p = (...emails: string[]) => emails.map((email) => ({ nom: "", email }));

  it("reconnaît un contact par son adresse exacte (casse ignorée)", () => {
    expect(rapprocherParticipants(p("paul@groupe-lafourcade.com", "claire.dubois@SFP.fr"), clients, ["groupe-lafourcade.com"])).toEqual({
      tiersId: "sfp",
      raisonSociale: "SFP",
      contactId: "claire",
      contactNom: "Claire Dubois",
      motif: "contact",
      email: "claire.dubois@sfp.fr",
    });
    // adresse personnelle enregistrée sur un contact : l'adresse exacte suffit
    expect(rapprocherParticipants(p("lea.martin@gmail.com"), clients)).toMatchObject({ tiersId: "abc", contactId: "perso" });
  });
  it("propose le client par le domaine de l'entreprise", () => {
    expect(rapprocherParticipants(p("direction@sfp.fr"), clients)).toMatchObject({ tiersId: "sfp", contactId: null, motif: "domaine", email: "direction@sfp.fr" });
  });
  it("ne devine pas avec une messagerie publique, un domaine interne ou plusieurs clients possibles", () => {
    expect(rapprocherParticipants(p("quelquun@gmail.com"), clients)).toBeNull();
    expect(rapprocherParticipants(p("paul@groupe-lafourcade.com"), clients, ["groupe-lafourcade.com"])).toBeNull();
    expect(rapprocherParticipants(p("jean@xyz.fr"), clients)).toBeNull(); // XYZ et XYZ Services
    expect(rapprocherParticipants(p("direction@sfp.fr", "marc@abc-conseil.com"), clients)).toMatchObject({ tiersId: "abc", motif: "contact" });
    expect(rapprocherParticipants(p("direction@sfp.fr", "autre@abc-conseil.com"), clients)).toBeNull();
    expect(rapprocherParticipants([], clients)).toBeNull();
    expect(rapprocherParticipants(p("pas-une-adresse"), clients)).toBeNull();
  });
  it("lit le domaine d'une adresse", () => {
    expect(domaineEmail("Claire@SFP.fr")).toBe("sfp.fr");
    expect(domaineEmail(null)).toBeNull();
    expect(domaineEmail("sans-arobase")).toBeNull();
  });
});
