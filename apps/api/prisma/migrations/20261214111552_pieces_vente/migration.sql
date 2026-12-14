-- CreateEnum
CREATE TYPE "TypePiece" AS ENUM ('DEVIS', 'COMMANDE');

-- CreateEnum
CREATE TYPE "StatutPiece" AS ENUM ('BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EN_COURS', 'PREPAREE', 'LIVREE', 'ANNULEE');

-- CreateEnum
CREATE TYPE "TypeLigne" AS ENUM ('ARTICLE', 'TEXTE');

-- CreateTable
CREATE TABLE "Compteur" (
    "cle" TEXT NOT NULL,
    "valeur" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Compteur_pkey" PRIMARY KEY ("cle")
);

-- CreateTable
CREATE TABLE "PieceVente" (
    "id" TEXT NOT NULL,
    "type" "TypePiece" NOT NULL,
    "numero" TEXT NOT NULL,
    "statut" "StatutPiece" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateValidite" TIMESTAMP(3),
    "clientId" TEXT NOT NULL,
    "clientNom" TEXT NOT NULL,
    "clientAdresse" TEXT,
    "clientCodePostal" TEXT,
    "clientVille" TEXT,
    "clientSiren" TEXT,
    "clientTva" TEXT,
    "objet" TEXT,
    "referenceClient" TEXT,
    "conditionsPaiement" TEXT,
    "notes" TEXT,
    "totalHT" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalTVA" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalTTC" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "origineId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PieceVente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LignePiece" (
    "id" TEXT NOT NULL,
    "pieceId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "type" "TypeLigne" NOT NULL DEFAULT 'ARTICLE',
    "articleId" TEXT,
    "code" TEXT,
    "designation" TEXT NOT NULL,
    "quantite" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "unite" TEXT,
    "prixUnitaireHT" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "remisePct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tauxTva" DECIMAL(5,2) NOT NULL DEFAULT 20,
    "ecoParticipationHT" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "prixAchatHT" DECIMAL(12,4),
    "montantHT" DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "LignePiece_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PieceVente_numero_key" ON "PieceVente"("numero");

-- AddForeignKey
ALTER TABLE "PieceVente" ADD CONSTRAINT "PieceVente_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceVente" ADD CONSTRAINT "PieceVente_origineId_fkey" FOREIGN KEY ("origineId") REFERENCES "PieceVente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePiece" ADD CONSTRAINT "LignePiece_pieceId_fkey" FOREIGN KEY ("pieceId") REFERENCES "PieceVente"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePiece" ADD CONSTRAINT "LignePiece_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE SET NULL ON UPDATE CASCADE;
