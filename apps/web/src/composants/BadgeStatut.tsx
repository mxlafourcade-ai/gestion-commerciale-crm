import type { StatutPiece, TypePiece } from "../types";
import { devisExpire, LIBELLES_STATUT } from "../utils/pieces";

/** Pastille de statut d'une pièce ; un devis dont la validité est dépassée affiche « Expiré ». */
export function BadgeStatut({ piece }: { piece: { type: TypePiece; statut: StatutPiece; dateValidite: string | null } }) {
  if (devisExpire(piece))
    return (
      <span className="badge statut statut-expire" title={`${LIBELLES_STATUT[piece.statut]}, date de validité dépassée`}>
        Expiré
      </span>
    );
  return <span className={`badge statut statut-${piece.statut.toLowerCase()}`}>{LIBELLES_STATUT[piece.statut]}</span>;
}
