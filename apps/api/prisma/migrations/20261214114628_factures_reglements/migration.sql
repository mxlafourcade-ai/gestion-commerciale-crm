-- CreateEnum
CREATE TYPE "SensReglement" AS ENUM ('ENCAISSEMENT', 'REMBOURSEMENT', 'COMPENSATION');

-- CreateEnum
CREATE TYPE "ModeReglement" AS ENUM ('VIREMENT', 'CHEQUE', 'CARTE', 'ESPECES', 'PRELEVEMENT', 'COMPENSATION');

-- AlterEnum
ALTER TYPE "StatutPiece" ADD VALUE 'VALIDEE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TypePiece" ADD VALUE 'FACTURE';
ALTER TYPE "TypePiece" ADD VALUE 'AVOIR';

-- AlterTable
ALTER TABLE "PieceVente" ADD COLUMN     "adresseLivraison" TEXT,
ADD COLUMN     "categorieOperation" TEXT,
ADD COLUMN     "dateEcheance" TIMESTAMP(3),
ADD COLUMN     "dateValidation" TIMESTAMP(3),
ADD COLUMN     "empreinte" TEXT,
ADD COLUMN     "empreintePrecedente" TEXT;

-- CreateTable
CREATE TABLE "Reglement" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "sens" "SensReglement" NOT NULL,
    "mode" "ModeReglement" NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,
    "clientId" TEXT NOT NULL,
    "reference" TEXT,
    "commentaire" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reglement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Affectation" (
    "id" TEXT NOT NULL,
    "reglementId" TEXT NOT NULL,
    "pieceId" TEXT NOT NULL,
    "montant" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "Affectation_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Reglement" ADD CONSTRAINT "Reglement_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affectation" ADD CONSTRAINT "Affectation_reglementId_fkey" FOREIGN KEY ("reglementId") REFERENCES "Reglement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affectation" ADD CONSTRAINT "Affectation_pieceId_fkey" FOREIGN KEY ("pieceId") REFERENCES "PieceVente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une facture ou un avoir validé est inaltérable : ni modification, ni suppression, ni changement de ses lignes.
CREATE FUNCTION piece_validee_immuable() RETURNS trigger AS $$
BEGIN
  IF OLD."type"::text IN ('FACTURE', 'AVOIR') AND OLD."statut"::text = 'VALIDEE' THEN
    RAISE EXCEPTION 'La pièce % est validée : elle ne peut être ni modifiée ni supprimée (faites un avoir).', OLD."numero";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER piece_validee_immuable
  BEFORE UPDATE OR DELETE ON "PieceVente"
  FOR EACH ROW EXECUTE FUNCTION piece_validee_immuable();

CREATE FUNCTION ligne_piece_validee_immuable() RETURNS trigger AS $$
DECLARE
  p RECORD;
BEGIN
  SELECT "type"::text AS t, "statut"::text AS s, "numero" INTO p FROM "PieceVente" WHERE "id" = COALESCE(NEW."pieceId", OLD."pieceId");
  IF p.t IN ('FACTURE', 'AVOIR') AND p.s = 'VALIDEE' THEN
    RAISE EXCEPTION 'La pièce % est validée : ses lignes ne peuvent plus changer.', p."numero";
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ligne_piece_validee_immuable
  BEFORE INSERT OR UPDATE OR DELETE ON "LignePiece"
  FOR EACH ROW EXECUTE FUNCTION ligne_piece_validee_immuable();
