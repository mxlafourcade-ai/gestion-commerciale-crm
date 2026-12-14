import type { EtatPaiement, StatutPiece, TypePiece } from "../types";
import { etatFacturation, joursDeRetard, LIBELLES_ETAT } from "../utils/facturation";
import { dateCourte } from "../pages/ListePieces";

/** Pastille d'une facture ou d'un avoir : brouillon, à payer, partiellement payée, en retard, payée, à rembourser… */
export function BadgeFacturation({
  piece,
}: {
  piece: { type: TypePiece; statut: StatutPiece; totalTTC: number; solde?: number; etatPaiement?: EtatPaiement; dateEcheance?: string | null };
}) {
  const etat = etatFacturation(piece);
  const retard = joursDeRetard(piece);
  const titre = retard ? `Échéance du ${dateCourte(piece.dateEcheance)} dépassée de ${retard} jour${retard > 1 ? "s" : ""}` : undefined;
  return (
    <span className={`badge statut etat-${etat.toLowerCase()}`} title={titre}>
      {LIBELLES_ETAT[etat]}
    </span>
  );
}
