import { describe, expect, it } from "vitest";
import { analyserClasseur } from "../src/domain/importClients.js";
import { classeur } from "./outils.js";

const SFP = { "Code client": "GRP-0002", "Raison sociale": "SOCIETE DE FORMAGE PLASTIQUE (SFP)", SIREN: "627 220 254", "Intra-groupe (oui/non)": "oui", "Code postal": "79200", Ville: "Châtillon-sur-Thouet", "Contact principal": "Jean Test", "E-mail contact": "jean@example.com" };

describe("analyse du classeur clients", () => {
  it("lit une ligne valide et complète la TVA", async () => {
    const { clients, anomalies } = await analyserClasseur(await classeur([SFP]));
    expect(anomalies).toEqual([]);
    expect(clients).toHaveLength(1);
    expect(clients[0]).toMatchObject({ code: "GRP-0002", siren: "627220254", tvaIntracom: "FR66627220254", intraGroupe: true, type: "CLIENT", contact: { nom: "Jean Test" } });
  });

  it("ignore les lignes vides et numérote les codes manquants", async () => {
    const { clients } = await analyserClasseur(await classeur([{ "Raison sociale": "A" }, {}, { "Raison sociale": "B" }]));
    expect(clients.map((c) => c.code)).toEqual(["CLI-0001", "CLI-0002"]);
  });

  it("signale SIREN invalide, doublons et e-mail faux", async () => {
    const { clients, anomalies } = await analyserClasseur(
      await classeur([SFP, { ...SFP, "Code client": "X2" }, { "Raison sociale": "Mauvais", SIREN: "123456789" }, { "Raison sociale": "Mail", "E-mail facturation": "pas-un-mail" }]),
    );
    expect(clients).toHaveLength(1);
    const messages = anomalies.filter((a) => a.gravite === "erreur").map((a) => `${a.ligne}:${a.message}`);
    expect(messages).toEqual(expect.arrayContaining([expect.stringMatching(/^3:SIREN en double/), expect.stringMatching(/^4:SIREN invalide/), expect.stringMatching(/^5:Adresse e-mail invalide/)]));
  });

  it("avertit si la TVA ne correspond pas au SIREN", async () => {
    const { clients, anomalies } = await analyserClasseur(await classeur([{ ...SFP, "N° TVA intracom": "FR00627220254" }]));
    expect(clients).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({ gravite: "avertissement" });
  });

  it("refuse un classeur sans colonne Raison sociale", async () => {
    const { clients, anomalies } = await analyserClasseur(await classeur([{ Nom: "x" }], ["Nom"]));
    expect(clients).toEqual([]);
    expect(anomalies[0]?.gravite).toBe("erreur");
  });
});
