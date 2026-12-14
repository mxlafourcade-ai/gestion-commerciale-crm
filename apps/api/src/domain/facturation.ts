// Règles de facturation : échéance, catégorie d'opération, mentions légales, empreinte d'inaltérabilité, soldes.
import { createHash } from "node:crypto";
import { canonique } from "../audit.js";

/**
 * Date d'échéance à partir des conditions de paiement en clair :
 * « à réception » / « comptant » -> date de facture ; « 45 jours fin de mois » ; « 30 jours ». Par défaut 30 jours.
 * Plafonds légaux (art. L441-10 du code de commerce) : 60 jours date de facture ou 45 jours fin de mois.
 */
export function calculerEcheance(dateFacture: Date, conditions: string | null | undefined): Date {
  const c = (conditions ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const d = new Date(dateFacture);
  if (/reception|comptant|immediat/.test(c)) return d;
  const m = /(\d{1,3})\s*j/.exec(c);
  const jours = m ? Math.min(Number(m[1]), 60) : 30;
  if (/fin de mois|fdm/.test(c)) {
    const j = Math.min(jours, 45);
    const x = new Date(d.getTime() + j * 86400_000);
    return new Date(x.getFullYear(), x.getMonth() + 1, 0, 12);
  }
  return new Date(d.getTime() + jours * 86400_000);
}

export type CategorieOperation = "BIENS" | "SERVICES" | "MIXTE";

/** Catégorie d'opération (livraison de biens, prestation de services ou les deux), d'après le type des articles. */
export function categorieOperation(typesArticles: (string | null)[]): CategorieOperation {
  const biens = typesArticles.some((t) => t === "STOCKE");
  const services = typesArticles.some((t) => t !== "STOCKE");
  if (biens && services) return "MIXTE";
  return biens ? "BIENS" : "SERVICES";
}

export const LIBELLES_CATEGORIE: Record<CategorieOperation, string> = {
  BIENS: "Livraison de biens",
  SERVICES: "Prestation de services",
  MIXTE: "Livraison de biens et prestation de services",
};

/** Mentions de pied de facture exigées entre professionnels (art. L441-9 et D441-5 du code de commerce). */
export const MENTIONS_PAIEMENT = [
  "Pas d'escompte pour paiement anticipé.",
  "En cas de retard de paiement : pénalités au taux de 3 fois le taux d'intérêt légal, exigibles dès le lendemain de l'échéance.",
  "Indemnité forfaitaire pour frais de recouvrement en cas de retard : 40 €.",
];

/** Empreinte SHA-256 du contenu validé d'une facture, chaînée à la facture validée précédente. */
export function empreinteFacture(contenu: unknown, precedente: string | null): string {
  return createHash("sha256").update(canonique([precedente ?? "", contenu])).digest("hex");
}

/** Solde restant d'une pièce (en euros, arrondi au centime) : total TTC moins ce qui lui est affecté. */
export function solde(totalTTC: number, affectations: number[]): number {
  const cents = Math.round(totalTTC * 100) - affectations.reduce((s, a) => s + Math.round(a * 100), 0);
  return cents / 100;
}

export type EtatPaiement = "NON_PAYEE" | "PARTIELLE" | "PAYEE";

export function etatPaiement(totalTTC: number, affectations: number[]): EtatPaiement {
  const reste = solde(totalTTC, affectations);
  if (reste <= 0) return "PAYEE";
  return reste < totalTTC ? "PARTIELLE" : "NON_PAYEE";
}
