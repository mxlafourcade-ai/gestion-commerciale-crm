import { describe, expect, it } from "vitest";
import {
  choisirTypeMime,
  demarrerChrono,
  dureeChrono,
  extensionAudio,
  formatChrono,
  formatTaille,
  messageErreurMicro,
  messageErreurTranscription,
  niveauSonore,
  pauseChrono,
  problemeCompatibilite,
  reprendreChrono,
  typeMimeDepot,
} from "./audio";

describe("choix du format d'enregistrement", () => {
  it("préfère Opus en WebM (Chrome, Edge, Firefox)", () => {
    expect(choisirTypeMime((t) => t.startsWith("audio/webm") || t === "audio/mp4")).toBe("audio/webm;codecs=opus");
  });
  it("prend MP4 sous Safari et sur iPhone", () => {
    expect(choisirTypeMime((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(choisirTypeMime((t) => t.startsWith("audio/mp4"))).toBe("audio/mp4;codecs=mp4a.40.2");
  });
  it("laisse le navigateur choisir s'il ne sait rien dire", () => {
    expect(choisirTypeMime(undefined)).toBeNull();
    expect(choisirTypeMime(() => false)).toBeNull();
    expect(
      choisirTypeMime(() => {
        throw new Error("non pris en charge");
      }),
    ).toBeNull();
  });
  it("donne l'extension et le type déposés", () => {
    expect(extensionAudio("audio/webm;codecs=opus")).toBe("webm");
    expect(extensionAudio("audio/mp4")).toBe("m4a");
    expect(extensionAudio("audio/ogg;codecs=opus")).toBe("ogg");
    expect(extensionAudio("")).toBe("webm");
    expect(typeMimeDepot("audio/mp4;codecs=mp4a.40.2")).toBe("audio/mp4");
    expect(typeMimeDepot("")).toBe("audio/webm");
    expect(typeMimeDepot("video/webm")).toBe("audio/webm");
  });
});

describe("chronomètre", () => {
  it("déduit les pauses", () => {
    let c = demarrerChrono(1_000);
    expect(dureeChrono(c, 61_000)).toBe(60_000);
    c = pauseChrono(c, 61_000);
    expect(dureeChrono(c, 500_000)).toBe(60_000); // en pause, le temps ne compte pas
    expect(pauseChrono(c, 600_000)).toBe(c); // deux pauses de suite : sans effet
    c = reprendreChrono(c, 500_000);
    expect(reprendreChrono(c, 510_000)).toBe(c);
    expect(dureeChrono(c, 530_000)).toBe(90_000);
  });
  it("s'affiche en minutes, puis en heures", () => {
    expect(formatChrono(0)).toBe("00:00");
    expect(formatChrono(247_900)).toBe("04:07");
    expect(formatChrono(3_725_000)).toBe("1:02:05");
    expect(formatChrono(-5)).toBe("00:00");
  });
  it("affiche la taille", () => {
    expect(formatTaille(850 * 1024)).toBe("850 ko");
    expect(formatTaille(13 * 1024 * 1024 + 400 * 1024)).toMatch(/^13,4\sMo$/);
    expect(formatTaille(10)).toBe("1 ko");
  });
});

describe("niveau sonore", () => {
  it("vaut 0 en silence et monte avec le volume, plafonné à 1", () => {
    expect(niveauSonore(new Uint8Array(256).fill(128))).toBe(0);
    expect(niveauSonore([])).toBe(0);
    const faible = niveauSonore(Uint8Array.from({ length: 256 }, (_, i) => (i % 2 ? 136 : 120)));
    const fort = niveauSonore(Uint8Array.from({ length: 256 }, (_, i) => (i % 2 ? 200 : 56)));
    expect(faible).toBeGreaterThan(0);
    expect(fort).toBeGreaterThan(faible);
    expect(niveauSonore(Uint8Array.from({ length: 256 }, (_, i) => (i % 2 ? 255 : 0)))).toBe(1);
  });
});

describe("erreurs", () => {
  it("détecte un navigateur incompatible ou une page non sécurisée", () => {
    expect(problemeCompatibilite({ getUserMedia: true, mediaRecorder: true, contexteSecurise: true })).toBeNull();
    expect(problemeCompatibilite({ getUserMedia: true, mediaRecorder: false, contexteSecurise: true })).toMatch(/ne sait pas enregistrer/);
    expect(problemeCompatibilite({ getUserMedia: false, mediaRecorder: false, contexteSecurise: false })).toMatch(/https/);
  });
  it("explique un micro refusé, absent ou occupé", () => {
    expect(messageErreurMicro({ name: "NotAllowedError" })).toMatch(/refusé/);
    expect(messageErreurMicro({ name: "NotFoundError" })).toMatch(/Aucun micro/);
    expect(messageErreurMicro({ name: "NotReadableError" })).toMatch(/autre application/);
    expect(messageErreurMicro(new Error("?"))).toMatch(/Impossible de démarrer/);
    expect(messageErreurMicro(null)).toMatch(/Impossible de démarrer/);
  });
  it("explique les erreurs de transcription", () => {
    expect(messageErreurTranscription(503, "x").detail).toMatch(/MISTRAL_API_KEY/);
    expect(messageErreurTranscription(502, "Mistral ne répond pas.").detail).toMatch(/^Mistral ne répond pas\. .*réessayez/);
    expect(messageErreurTranscription(409, "x").titre).toMatch(/Aucun enregistrement/);
    expect(messageErreurTranscription(0, "x").titre).toMatch(/injoignable/);
    expect(messageErreurTranscription(500, "Erreur interne.").detail).toBe("Erreur interne.");
  });
});
