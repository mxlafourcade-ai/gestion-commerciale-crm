import { createHash } from "node:crypto";

export interface EntreeAudit {
  horodatage: string;
  utilisateur: string;
  action: string;
  objet: string;
  objetId: string;
  avant?: unknown;
  apres?: unknown;
}

/** JSON canonique : clés triées récursivement, pour que l'empreinte ne dépende pas de l'ordre de stockage (jsonb trie les clés). */
export function canonique(v: unknown): string {
  if (v === undefined || v === null) return "null";
  if (Array.isArray(v)) return `[${v.map(canonique).join(",")}]`;
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonique(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** Empreinte SHA-256 d'une entrée, chaînée à la précédente : toute modification a posteriori casse la chaîne. */
export function empreinte(entree: EntreeAudit, precedente: string | null): string {
  const canon = canonique([precedente ?? "", entree.horodatage, entree.utilisateur, entree.action, entree.objet, entree.objetId, entree.avant ?? null, entree.apres ?? null]);
  return createHash("sha256").update(canon).digest("hex");
}

/** Vérifie une chaîne d'entrées ; renvoie l'index de la première entrée altérée, ou -1. */
export function verifierChaine(entrees: (EntreeAudit & { empreinte: string; precedente: string | null })[]): number {
  let prec: string | null = null;
  for (let i = 0; i < entrees.length; i++) {
    const e = entrees[i]!;
    if (e.precedente !== prec || empreinte(e, prec) !== e.empreinte) return i;
    prec = e.empreinte;
  }
  return -1;
}
