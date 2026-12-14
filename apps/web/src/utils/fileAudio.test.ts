import { describe, expect, it } from "vitest";
import { cleDuCoffre, coffreMemoire, DUREE_MAX_LOCALE_MS, estHorsLigne, FileAttenteAudio, type EnregistrementChiffre, type FonctionDepot } from "./fileAudio";

const horsLigne = Object.assign(new Error("Serveur injoignable."), { statut: 0 });
const audio = (texte = "enregistrement du rendez-vous ".repeat(50)) => new Blob([texte], { type: "audio/webm;codecs=opus" });

function file(depot: FonctionDepot, horloge = { t: 1_000_000 }) {
  const coffre = coffreMemoire();
  return { coffre, horloge, f: new FileAttenteAudio(coffre, depot, () => horloge.t) };
}

describe("file d'attente hors ligne", () => {
  it("garde l'audio chiffré avec une clé non extractible", async () => {
    const { coffre, f } = file(async () => undefined);
    const a = audio();
    await f.garder("s1", a, 65_000);
    const cle = await cleDuCoffre(coffre);
    expect(cle.extractable).toBe(false);
    expect(cle.algorithm).toMatchObject({ name: "AES-GCM", length: 256 });
    expect(await cleDuCoffre(coffre)).toBe(cle); // générée une seule fois
    const brut = (await coffre.lire<EnregistrementChiffre>("enregistrements", "s1"))!;
    expect(new TextDecoder().decode(brut.chiffre)).not.toContain("rendez-vous");
    expect(brut.iv).toHaveLength(12);
    expect(await f.infos("s1")).toEqual({ sessionId: "s1", typeMime: "audio/webm;codecs=opus", dureeMs: 65_000, octets: a.size, creeLe: 1_000_000 });
    const relu = (await f.lireAudio("s1"))!;
    expect(await relu.text()).toBe(await a.text());
    expect(relu.type).toBe("audio/webm;codecs=opus");
  });

  it("refuse un enregistrement altéré", async () => {
    const { coffre, f } = file(async () => undefined);
    await f.garder("s1", audio(), 1000);
    const brut = (await coffre.lire<EnregistrementChiffre>("enregistrements", "s1"))!;
    new Uint8Array(brut.chiffre)[0] ^= 1;
    await expect(f.lireAudio("s1")).rejects.toThrow();
  });

  it("garde l'enregistrement si le réseau manque, puis l'efface une fois déposé", async () => {
    let reseau = false;
    const deposes: { id: string; texte: string }[] = [];
    const { f } = file(async (id, a, onProgression) => {
      if (!reseau) throw horsLigne;
      onProgression?.(0.5);
      deposes.push({ id, texte: await a.text() });
    });
    await f.garder("s1", audio("bonjour ".repeat(10)), 1000);
    const echec = await f.envoyer("s1");
    expect(echec).toMatchObject({ ok: false, horsLigne: true });
    expect(await f.infos("s1")).not.toBeNull();
    reseau = true;
    const progression: number[] = [];
    expect(await f.envoyer("s1", (p) => progression.push(p))).toEqual({ ok: true });
    expect(progression).toEqual([0.5]);
    expect(deposes).toEqual([{ id: "s1", texte: "bonjour ".repeat(10) }]);
    expect(await f.infos("s1")).toBeNull();
    expect(await f.envoyer("s1")).toEqual({ ok: false, absent: true });
  });

  it("garde l'enregistrement si l'API le refuse (pas une panne de réseau)", async () => {
    const refus = Object.assign(new Error("Ce rendez-vous est déjà validé."), { statut: 409 });
    const { f } = file(async () => {
      throw refus;
    });
    await f.garder("s1", audio(), 1000);
    expect(await f.envoyer("s1")).toEqual({ ok: false, horsLigne: false, erreur: refus });
    expect(await f.infos("s1")).not.toBeNull();
  });

  it("n'envoie qu'une fois si le bouton et le retour du réseau arrivent ensemble", async () => {
    let appels = 0;
    let liberer = () => {};
    const { f } = file(() => {
      appels++;
      return new Promise<void>((r) => (liberer = r));
    });
    await f.garder("s1", audio(), 1000);
    const a = f.envoyer("s1");
    const b = f.envoyer("s1");
    expect(f.envoiEnCours("s1")).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    liberer();
    expect(await a).toEqual({ ok: true });
    expect(await b).toEqual({ ok: true });
    expect(appels).toBe(1);
    expect(f.envoiEnCours("s1")).toBe(false);
  });

  it("envoie tout ce qui attend et signale les changements", async () => {
    const { f } = file(async (id) => {
      if (id === "s2") throw horsLigne;
    });
    let changements = 0;
    f.addEventListener("changement", () => changements++);
    await f.garder("s1", audio(), 1000);
    await f.garder("s2", audio(), 1000);
    expect((await f.enAttente()).map((e) => e.sessionId).sort()).toEqual(["s1", "s2"]);
    expect(await f.envoyerTout()).toEqual({ envoyes: 1, restants: 1 });
    expect((await f.enAttente()).map((e) => e.sessionId)).toEqual(["s2"]);
    expect(changements).toBe(3); // deux ajouts, une suppression
  });

  it("efface les enregistrements locaux de plus de 72 h", async () => {
    const { f, horloge } = file(async () => undefined);
    await f.garder("s1", audio(), 1000);
    horloge.t += DUREE_MAX_LOCALE_MS - 1;
    expect(await f.infos("s1")).not.toBeNull();
    horloge.t += 2;
    expect(await f.infos("s1")).toBeNull();
    expect(await f.enAttente()).toEqual([]);
  });

  it("reconnaît une panne de réseau", () => {
    expect(estHorsLigne(horsLigne)).toBe(true);
    expect(estHorsLigne({ statut: 502 })).toBe(false);
    expect(estHorsLigne(new Error("x"))).toBe(false);
    expect(estHorsLigne(null)).toBe(false);
  });
});
