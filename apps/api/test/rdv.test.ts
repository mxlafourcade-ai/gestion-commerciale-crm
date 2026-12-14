import { describe, expect, it } from "vitest";
import { extraitPresent, lireVtt, mediane, normaliser } from "../src/domain/rdv.js";

const VTT = `WEBVTT

0a1b2c3d-4e5f-6789-abcd-ef0123456789/12-0
00:00:01.000 --> 00:00:04.000
<v Paul Martin>Bonjour, merci de nous recevoir.</v>

0a1b2c3d-4e5f-6789-abcd-ef0123456789/13-0
00:00:05.000 --> 00:00:09.000
<v Claire Dubois>Il nous faudrait cinq écrans 27 pouces</v>

0a1b2c3d-4e5f-6789-abcd-ef0123456789/13-1
00:00:09.000 --> 00:00:12.000
<v Claire Dubois>pour le service compta, avant fin janvier.</v>
`;

describe("rendez-vous assistés", () => {
  it("lit une transcription Teams .vtt et regroupe les répliques", () => {
    expect(lireVtt(VTT)).toBe("Paul Martin : Bonjour, merci de nous recevoir.\nClaire Dubois : Il nous faudrait cinq écrans 27 pouces pour le service compta, avant fin janvier.");
    expect(lireVtt("  simples notes  ")).toBe("simples notes");
  });

  it("vérifie qu'un extrait cité figure bien dans le texte", () => {
    const t = lireVtt(VTT);
    expect(extraitPresent("Il nous faudrait cinq écrans 27 pouces", t)).toBe(true);
    expect(extraitPresent("il nous faudrait cinq ecrans 27 pouces !", t)).toBe(true);
    expect(extraitPresent("cinq écrans 27 pouces … avant fin janvier", t)).toBe(true);
    expect(extraitPresent("dix écrans 32 pouces", t)).toBe(false);
    expect(extraitPresent("", t)).toBe(false);
    expect(normaliser("Écran  27\"")).toBe("ecran 27");
  });

  it("calcule une médiane", () => {
    expect(mediane([])).toBeNull();
    expect(mediane([5, 1, 3])).toBe(3);
    expect(mediane([4, 1, 3, 2])).toBe(2.5);
  });
});
