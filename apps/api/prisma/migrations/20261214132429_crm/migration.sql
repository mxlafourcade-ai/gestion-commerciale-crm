-- CreateEnum
CREATE TYPE "EtapeOpportunite" AS ENUM ('DECOUVERTE', 'PROPOSITION', 'NEGOCIATION', 'GAGNEE', 'PERDUE');

-- CreateEnum
CREATE TYPE "TypeActivite" AS ENUM ('RDV', 'APPEL', 'EMAIL', 'TACHE', 'NOTE');

-- CreateEnum
CREATE TYPE "ConsentementRDV" AS ENUM ('ACCORD_ORAL', 'ACCORD_ECRIT', 'REFUS');

-- CreateEnum
CREATE TYPE "SourceRDV" AS ENUM ('TRANSCRIPTION_TEAMS', 'TRANSCRIPTION_AUTRE', 'NOTES_COMMERCIAL');

-- CreateEnum
CREATE TYPE "StatutSessionRDV" AS ENUM ('EN_COURS', 'ANALYSEE', 'VALIDEE');

-- CreateEnum
CREATE TYPE "StatutProposition" AS ENUM ('PROPOSEE', 'ACCEPTEE', 'MODIFIEE', 'REJETEE');

-- AlterTable
ALTER TABLE "PieceVente" ADD COLUMN     "opportuniteId" TEXT;

-- CreateTable
CREATE TABLE "Opportunite" (
    "id" TEXT NOT NULL,
    "tiersId" TEXT NOT NULL,
    "titre" TEXT NOT NULL,
    "etape" "EtapeOpportunite" NOT NULL DEFAULT 'DECOUVERTE',
    "montantEstimeHT" DECIMAL(14,2),
    "dateCloturePrevue" TIMESTAMP(3),
    "commercialId" TEXT,
    "motifPerte" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Opportunite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Activite" (
    "id" TEXT NOT NULL,
    "type" "TypeActivite" NOT NULL,
    "tiersId" TEXT NOT NULL,
    "opportuniteId" TEXT,
    "contactId" TEXT,
    "responsableId" TEXT,
    "objet" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "dureeMinutes" INTEGER,
    "lieu" TEXT,
    "compteRendu" TEXT,
    "faite" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Activite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionRDV" (
    "id" TEXT NOT NULL,
    "activiteId" TEXT NOT NULL,
    "consentement" "ConsentementRDV" NOT NULL,
    "consentementPersonne" TEXT NOT NULL,
    "consentementLe" TIMESTAMP(3) NOT NULL,
    "consentementSaisiPar" TEXT NOT NULL,
    "source" "SourceRDV",
    "transcription" TEXT,
    "transcriptionPurgeeLe" TIMESTAMP(3),
    "synthese" JSONB,
    "modeleIA" TEXT,
    "statut" "StatutSessionRDV" NOT NULL DEFAULT 'EN_COURS',
    "devisId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SessionRDV_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropositionLigne" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "besoin" TEXT NOT NULL,
    "extrait" TEXT NOT NULL,
    "extraitTrouve" BOOLEAN NOT NULL,
    "articleId" TEXT,
    "quantite" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "disponible" DECIMAL(12,3),
    "substitutions" JSONB,
    "remarque" TEXT,
    "statut" "StatutProposition" NOT NULL DEFAULT 'PROPOSEE',

    CONSTRAINT "PropositionLigne_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SessionRDV_activiteId_key" ON "SessionRDV"("activiteId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionRDV_devisId_key" ON "SessionRDV"("devisId");

-- AddForeignKey
ALTER TABLE "PieceVente" ADD CONSTRAINT "PieceVente_opportuniteId_fkey" FOREIGN KEY ("opportuniteId") REFERENCES "Opportunite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunite" ADD CONSTRAINT "Opportunite_tiersId_fkey" FOREIGN KEY ("tiersId") REFERENCES "Tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunite" ADD CONSTRAINT "Opportunite_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "Utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activite" ADD CONSTRAINT "Activite_tiersId_fkey" FOREIGN KEY ("tiersId") REFERENCES "Tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activite" ADD CONSTRAINT "Activite_opportuniteId_fkey" FOREIGN KEY ("opportuniteId") REFERENCES "Opportunite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activite" ADD CONSTRAINT "Activite_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activite" ADD CONSTRAINT "Activite_responsableId_fkey" FOREIGN KEY ("responsableId") REFERENCES "Utilisateur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRDV" ADD CONSTRAINT "SessionRDV_activiteId_fkey" FOREIGN KEY ("activiteId") REFERENCES "Activite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRDV" ADD CONSTRAINT "SessionRDV_devisId_fkey" FOREIGN KEY ("devisId") REFERENCES "PieceVente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropositionLigne" ADD CONSTRAINT "PropositionLigne_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "SessionRDV"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropositionLigne" ADD CONSTRAINT "PropositionLigne_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE SET NULL ON UPDATE CASCADE;
