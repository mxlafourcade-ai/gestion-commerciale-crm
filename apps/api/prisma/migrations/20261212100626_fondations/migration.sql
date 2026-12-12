-- CreateEnum
CREATE TYPE "TypeTiers" AS ENUM ('CLIENT', 'PROSPECT', 'FOURNISSEUR');

-- CreateTable
CREATE TABLE "Societe" (
    "id" TEXT NOT NULL,
    "raisonSociale" TEXT NOT NULL,
    "siren" TEXT,
    "tvaIntracom" TEXT,
    "adresse" TEXT,
    "codePostal" TEXT,
    "ville" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Societe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tiers" (
    "id" TEXT NOT NULL,
    "societeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "TypeTiers" NOT NULL DEFAULT 'CLIENT',
    "raisonSociale" TEXT NOT NULL,
    "siren" TEXT,
    "tvaIntracom" TEXT,
    "intraGroupe" BOOLEAN NOT NULL DEFAULT false,
    "adresse" TEXT,
    "codePostal" TEXT,
    "ville" TEXT,
    "pays" TEXT NOT NULL DEFAULT 'France',
    "telephone" TEXT,
    "emailFacturation" TEXT,
    "conditionsPaiement" TEXT,
    "grilleTarifaire" TEXT,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "tiersId" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "fonction" TEXT,
    "email" TEXT,
    "telephone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalAudit" (
    "id" BIGSERIAL NOT NULL,
    "horodatage" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "utilisateur" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "objet" TEXT NOT NULL,
    "objetId" TEXT NOT NULL,
    "avant" JSONB,
    "apres" JSONB,
    "empreinte" TEXT NOT NULL,
    "precedente" TEXT,

    CONSTRAINT "JournalAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Societe_siren_key" ON "Societe"("siren");

-- CreateIndex
CREATE UNIQUE INDEX "Tiers_societeId_code_key" ON "Tiers"("societeId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Tiers_societeId_siren_key" ON "Tiers"("societeId", "siren");

-- CreateIndex
CREATE UNIQUE INDEX "JournalAudit_empreinte_key" ON "JournalAudit"("empreinte");

-- AddForeignKey
ALTER TABLE "Tiers" ADD CONSTRAINT "Tiers_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_tiersId_fkey" FOREIGN KEY ("tiersId") REFERENCES "Tiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
