// Règles du stock : numéros de série, garanties, quantités, coût moyen.

/** Numéro de série normalisé : sans espaces autour, en majuscules (ex. numéro de service Dell « 7xk2p94 » -> « 7XK2P94 »). */
export function normaliserSerie(s: string): string {
  return s.trim().toUpperCase();
}

/**
 * Vérifie les numéros de série saisis pour une quantité.
 * Article suivi : quantité entière et exactement un numéro par unité, sans doublon. Article non suivi : aucun numéro.
 * Renvoie la liste normalisée ou un message d'erreur.
 */
export function verifierSeries(quantite: number, numeros: string[] | undefined | null, suiviSerie: boolean): { ok: true; series: string[] } | { ok: false; message: string } {
  const liste = (numeros ?? []).map(normaliserSerie).filter(Boolean);
  if (!suiviSerie) {
    return liste.length ? { ok: false, message: "Cet article n'est pas suivi par numéro de série." } : { ok: true, series: [] };
  }
  if (!Number.isInteger(quantite)) return { ok: false, message: "Un article suivi par numéro de série se compte à l'unité." };
  if (liste.length !== quantite) return { ok: false, message: `${quantite} numéro(s) de série attendu(s), ${liste.length} saisi(s).` };
  const doublons = liste.filter((s, i) => liste.indexOf(s) !== i);
  if (doublons.length) return { ok: false, message: `Numéro de série saisi deux fois : ${doublons[0]}.` };
  return { ok: true, series: liste };
}

/** Fin de garantie : date de sortie + durée en mois (fin de mois si le jour n'existe pas, ex. 31 janvier + 1 mois = 28 février). */
export function finGarantie(dateSortie: Date, mois: number | null | undefined): Date | null {
  if (!mois) return null;
  const d = new Date(dateSortie);
  const jour = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + mois);
  const dernierJour = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(jour, dernierJour));
  return d;
}

/** Arrondi d'une quantité au millième (les quantités sont stockées avec 3 décimales). */
export function arrondiQuantite(q: number): number {
  return Math.round(q * 1000) / 1000;
}

/** Coût moyen pondéré des entrées valorisées (réceptions avec prix), ou null si aucune. */
export function coutMoyenPondere(entrees: { quantite: number; prixUnitaireHT: number | null }[]): number | null {
  let qte = 0;
  let valeur = 0;
  for (const e of entrees) {
    if (e.quantite <= 0 || e.prixUnitaireHT == null) continue;
    qte += e.quantite;
    valeur += e.quantite * e.prixUnitaireHT;
  }
  return qte ? Math.round((valeur / qte) * 10000) / 10000 : null;
}

/** Quantité restant à préparer sur une ligne de commande. */
export function resteAPreparer(quantiteCommandee: number, quantitesPreparees: number[]): number {
  return Math.max(0, arrondiQuantite(quantiteCommandee - quantitesPreparees.reduce((s, q) => s + q, 0)));
}
