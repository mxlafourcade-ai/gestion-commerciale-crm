-- CreateEnum
CREATE TYPE "StatutImportCatalogue" AS ENUM ('RECHERCHE_GAMMES', 'LECTURE', 'PRET', 'ECHEC');

-- CreateEnum
CREATE TYPE "StatutGamme" AS ENUM ('NON_LUE', 'A_LIRE', 'EN_COURS', 'LUE', 'ECHEC');

-- CreateEnum
CREATE TYPE "StatutLigneCatalogue" AS ENUM ('PROPOSEE', 'CREEE', 'RATTACHEE');

-- AlterTable
ALTER TABLE "Tiers" ADD COLUMN     "siteWeb" TEXT;

-- CreateTable
CREATE TABLE "ImportCatalogue" (
    "id" TEXT NOT NULL,
    "societeId" TEXT NOT NULL,
    "fournisseurId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "domaine" TEXT NOT NULL,
    "statut" "StatutImportCatalogue" NOT NULL DEFAULT 'RECHERCHE_GAMMES',
    "erreur" TEXT,
    "remarque" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportCatalogue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GammeCatalogue" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "libelle" TEXT NOT NULL,
    "url" TEXT,
    "familleCode" TEXT,
    "statut" "StatutGamme" NOT NULL DEFAULT 'NON_LUE',
    "complete" BOOLEAN NOT NULL DEFAULT false,
    "erreur" TEXT,

    CONSTRAINT "GammeCatalogue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LigneCatalogue" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "gammeId" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "description" TEXT,
    "marque" TEXT,
    "referenceFabricant" TEXT NOT NULL,
    "referenceNormalisee" TEXT NOT NULL,
    "referenceFournisseur" TEXT,
    "familleCode" TEXT,
    "type" "TypeArticle" NOT NULL,
    "suiviSerie" BOOLEAN NOT NULL,
    "garantieMois" INTEGER,
    "dureeMois" INTEGER,
    "urlSource" TEXT,
    "fiable" BOOLEAN NOT NULL,
    "statut" "StatutLigneCatalogue" NOT NULL DEFAULT 'PROPOSEE',
    "articleId" TEXT,

    CONSTRAINT "LigneCatalogue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportCatalogue_societeId_fournisseurId_idx" ON "ImportCatalogue"("societeId", "fournisseurId");

-- CreateIndex
CREATE UNIQUE INDEX "LigneCatalogue_importId_referenceNormalisee_key" ON "LigneCatalogue"("importId", "referenceNormalisee");

-- AddForeignKey
ALTER TABLE "ImportCatalogue" ADD CONSTRAINT "ImportCatalogue_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportCatalogue" ADD CONSTRAINT "ImportCatalogue_fournisseurId_fkey" FOREIGN KEY ("fournisseurId") REFERENCES "Tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GammeCatalogue" ADD CONSTRAINT "GammeCatalogue_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ImportCatalogue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneCatalogue" ADD CONSTRAINT "LigneCatalogue_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ImportCatalogue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneCatalogue" ADD CONSTRAINT "LigneCatalogue_gammeId_fkey" FOREIGN KEY ("gammeId") REFERENCES "GammeCatalogue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

