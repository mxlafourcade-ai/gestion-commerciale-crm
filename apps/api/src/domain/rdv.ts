// Rendez-vous assistés : lecture des transcriptions Teams, contrôle des extraits cités par l'IA, indicateurs.

/**
 * Transcription Teams au format WebVTT (« Télécharger en .vtt ») vers un texte lisible :
 * une ligne « Interlocuteur : propos », les répliques consécutives d'une même personne regroupées.
 */
export function lireVtt(contenu: string): string {
  const texte = contenu.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (!/^WEBVTT/.test(texte.trimStart())) return texte.trim(); // déjà du texte simple
  const repliques: { qui: string; dit: string }[] = [];
  for (const bloc of texte.split(/\n{2,}/)) {
    const lignes = bloc.split("\n").filter((l) => l.trim() && !/-->/.test(l) && !/^WEBVTT|^NOTE\b|^STYLE\b/.test(l.trim()) && !/^[0-9a-f-]{8,}(\/\d+-\d+)?$/i.test(l.trim()) && !/^\d+$/.test(l.trim()));
    if (!lignes.length) continue;
    const brut = lignes.join(" ");
    const v = /<v\s+([^>]+)>([\s\S]*?)(<\/v>|$)/.exec(brut);
    const qui = (v ? v[1] : "").trim() || "?";
    const dit = (v ? v[2] : brut).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!dit) continue;
    const precedente = repliques.at(-1);
    if (precedente && precedente.qui === qui) precedente.dit += ` ${dit}`;
    else repliques.push({ qui, dit });
  }
  return repliques.map((r) => (r.qui === "?" ? r.dit : `${r.qui} : ${r.dit}`)).join("\n");
}

/** Forme comparable d'un texte : minuscules, sans accents ni ponctuation, espaces réduits. */
export function normaliser(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Vrai si l'extrait cité par l'IA figure réellement dans la transcription (aux accents, ponctuation et « … » près). */
export function extraitPresent(extrait: string, texte: string): boolean {
  const source = normaliser(texte);
  const morceaux = extrait.split(/\.\.\.|…|\[\.\.\.\]/).map(normaliser).filter((m) => m.length >= 3);
  if (!morceaux.length) return false;
  return morceaux.every((m) => source.includes(m));
}

/** Médiane (null si aucune valeur). */
export function mediane(valeurs: number[]): number | null {
  if (!valeurs.length) return null;
  const v = [...valeurs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Ce que l'on conserve après validation : uniquement les extraits cités, jamais la transcription complète. */
export const LONGUEUR_MAX_EXTRAIT = 400;
