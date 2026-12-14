// Calculs et règles des pièces de vente (devis, commandes).
// Montants en BigInt (dix-millionièmes d'euro) pour rester exacts même sur de grosses quantités.
import { versUnites } from "./prix.js";

export type TypePiece = "DEVIS" | "COMMANDE" | "FACTURE" | "AVOIR";
export type StatutPiece = "BROUILLON" | "ENVOYE" | "ACCEPTE" | "REFUSE" | "EN_COURS" | "PREPAREE" | "LIVREE" | "ANNULEE" | "VALIDEE";

const PREFIXES: Record<TypePiece, string> = { DEVIS: "DEV", COMMANDE: "CMD", FACTURE: "FAC", AVOIR: "AV" };

/** Numéro de pièce : DEV-2026-00001, CMD-2026-00042… (compteur annuel par type). */
export function numeroPiece(type: TypePiece, annee: number, valeur: number): string {
  return `${PREFIXES[type]}-${annee}-${String(valeur).padStart(5, "0")}`;
}

/** Changements de statut autorisés (la transformation devis → commande passe le devis en ACCEPTE). */
export const TRANSITIONS: Record<StatutPiece, StatutPiece[]> = {
  BROUILLON: ["ENVOYE", "REFUSE", "ANNULEE"],
  ENVOYE: ["BROUILLON", "ACCEPTE", "REFUSE", "ANNULEE"],
  REFUSE: ["BROUILLON"],
  ACCEPTE: [],
  EN_COURS: ["PREPAREE", "ANNULEE"],
  PREPAREE: ["LIVREE"],
  LIVREE: [],
  ANNULEE: [],
  VALIDEE: [],
};

/** Factures et avoirs : un brouillon se valide (route dédiée) ou s'abandonne ; une pièce validée ne change plus. */
const TRANSITIONS_FACTURATION: Partial<Record<StatutPiece, StatutPiece[]>> = { BROUILLON: ["ANNULEE"] };

export function estFacturation(type: TypePiece): boolean {
  return type === "FACTURE" || type === "AVOIR";
}

export function transitionPermise(de: StatutPiece, vers: StatutPiece, type: TypePiece = "DEVIS"): boolean {
  if (estFacturation(type)) return (TRANSITIONS_FACTURATION[de] ?? []).includes(vers);
  return TRANSITIONS[de].includes(vers);
}

/** Une pièce ne se modifie que tant qu'elle n'est ni acceptée, ni préparée, ni annulée. */
export function pieceModifiable(statut: StatutPiece): boolean {
  return statut === "BROUILLON" || statut === "ENVOYE" || statut === "REFUSE" || statut === "EN_COURS";
}

export interface LigneACalculer {
  type: "ARTICLE" | "TEXTE";
  quantite: number | string;
  prixUnitaireHT: number | string;
  remisePct?: number | string | null;
  tauxTva: number | string;
  ecoParticipationHT?: number | string | null;
}

// Échelles : prix en 1e-4 €, quantité en 1e-3, remise en 1e-2 %.
const centimes = (v: bigint, echelle: bigint) => {
  // arrondi au centime, demi s'éloignant de zéro
  const signe = v < 0n ? -1n : 1n;
  const a = v * signe;
  const diviseur = echelle / 100n;
  return signe * ((a + diviseur / 2n) / diviseur);
};

function quantiteMilliemes(q: number | string): bigint {
  return BigInt(Math.round(versUnites(q) / 10)); // versUnites renvoie des dix-millièmes
}

/** Montant HT d'une ligne en centimes : quantité × prix × (1 − remise), plus l'éco-participation. */
export function montantLigneCentimes(l: LigneACalculer): { produit: bigint; eco: bigint } {
  if (l.type === "TEXTE") return { produit: 0n, eco: 0n };
  const q = quantiteMilliemes(l.quantite); // 1e-3
  const pu = BigInt(versUnites(l.prixUnitaireHT)); // 1e-4
  const remise = BigInt(Math.round(versUnites(l.remisePct ?? 0) / 100)); // 1e-2 %
  if (remise < 0n || remise > 10000n) throw new Error("Remise entre 0 et 100 %.");
  // q(1e-3) × pu(1e-4) × (10000 − remise)(1e-4) → échelle 1e-11
  const produit = centimes(q * pu * (10000n - remise), 100_000_000_000n);
  const eco = centimes(q * BigInt(versUnites(l.ecoParticipationHT ?? 0)), 10_000_000n);
  return { produit, eco };
}

export interface Totaux {
  lignes: number[]; // montant HT de chaque ligne (éco-participation comprise), en euros
  totalHT: number;
  totalEco: number;
  ventilationTva: { taux: number; baseHT: number; montantTva: number }[];
  totalTVA: number;
  totalTTC: number;
}

/** Totaux d'une pièce. La TVA est calculée par taux sur la somme des bases (et non ligne à ligne). */
export function calculerTotaux(lignes: LigneACalculer[]): Totaux {
  const bases = new Map<string, bigint>();
  let totalHT = 0n;
  let totalEco = 0n;
  const montants: number[] = [];
  for (const l of lignes) {
    const { produit, eco } = montantLigneCentimes(l);
    const ht = produit + eco;
    montants.push(Number(ht) / 100);
    if (l.type === "TEXTE") continue;
    totalHT += ht;
    totalEco += eco;
    const taux = String(Number(l.tauxTva));
    bases.set(taux, (bases.get(taux) ?? 0n) + ht);
  }
  let totalTVA = 0n;
  const ventilationTva = [...bases.entries()]
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([taux, base]) => {
      const tauxCentiemes = BigInt(Math.round(Number(taux) * 100)); // 20 % -> 2000
      const tva = centimes(base * tauxCentiemes, 1_000_000n); // base en centimes × taux en 1e-4
      totalTVA += tva;
      return { taux: Number(taux), baseHT: Number(base) / 100, montantTva: Number(tva) / 100 };
    });
  return {
    lignes: montants,
    totalHT: Number(totalHT) / 100,
    totalEco: Number(totalEco) / 100,
    ventilationTva,
    totalTVA: Number(totalTVA) / 100,
    totalTTC: Number(totalHT + totalTVA) / 100,
  };
}
