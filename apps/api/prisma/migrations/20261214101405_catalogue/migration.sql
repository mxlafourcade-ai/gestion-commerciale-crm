-- CreateEnum
CREATE TYPE "TypeArticle" AS ENUM ('STOCKE', 'SERVICE', 'GARANTIE', 'LICENCE', 'ABONNEMENT', 'FORFAIT');

-- CreateEnum
CREATE TYPE "OrigineFiche" AS ENUM ('MANUELLE', 'IA');

-- CreateTable
CREATE TABLE "Famille" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Famille_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Article" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "description" TEXT,
    "familleId" TEXT,
    "type" "TypeArticle" NOT NULL DEFAULT 'STOCKE',
    "marque" TEXT,
    "referenceFabricant" TEXT,
    "referenceNormalisee" TEXT,
    "codeBarres" TEXT,
    "unite" TEXT NOT NULL DEFAULT 'U',
    "prixAchatHT" DECIMAL(12,4),
    "prixVenteHT" DECIMAL(12,2),
    "tauxTva" DECIMAL(5,2) NOT NULL DEFAULT 20,
    "ecoParticipationHT" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "suiviSerie" BOOLEAN NOT NULL DEFAULT false,
    "garantieMois" INTEGER,
    "dureeMois" INTEGER,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "origine" "OrigineFiche" NOT NULL DEFAULT 'MANUELLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Article_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArticleFournisseur" (
    "id" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "fournisseurId" TEXT NOT NULL,
    "referenceFournisseur" TEXT,
    "prixAchatHT" DECIMAL(12,4),
    "delaiJours" INTEGER,
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArticleFournisseur_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Famille_code_key" ON "Famille"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Article_code_key" ON "Article"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Article_referenceNormalisee_key" ON "Article"("referenceNormalisee");

-- CreateIndex
CREATE UNIQUE INDEX "Article_codeBarres_key" ON "Article"("codeBarres");

-- CreateIndex
CREATE UNIQUE INDEX "ArticleFournisseur_articleId_fournisseurId_key" ON "ArticleFournisseur"("articleId", "fournisseurId");

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_familleId_fkey" FOREIGN KEY ("familleId") REFERENCES "Famille"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArticleFournisseur" ADD CONSTRAINT "ArticleFournisseur_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArticleFournisseur" ADD CONSTRAINT "ArticleFournisseur_fournisseurId_fkey" FOREIGN KEY ("fournisseurId") REFERENCES "Tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Familles de départ, tirées des achats réels (Dell, Amazon, LDLC) ; modifiables ensuite.
INSERT INTO "Famille" ("id", "code", "libelle") VALUES
  (gen_random_uuid(), 'PC',  'Ordinateurs portables et fixes'),
  (gen_random_uuid(), 'ECR', 'Écrans et moniteurs'),
  (gen_random_uuid(), 'SRV', 'Serveurs et composants serveur'),
  (gen_random_uuid(), 'STO', 'Stockage (SSD, disques, NAS)'),
  (gen_random_uuid(), 'RES', 'Réseau et Wi-Fi'),
  (gen_random_uuid(), 'TEL', 'Téléphonie (IP, DECT, mobiles)'),
  (gen_random_uuid(), 'VIS', 'Visioconférence et audio'),
  (gen_random_uuid(), 'IMP', 'Impression et étiquettes'),
  (gen_random_uuid(), 'SCA', 'Lecteurs code-barres et terminaux'),
  (gen_random_uuid(), 'ACC', 'Câbles, accessoires et protections'),
  (gen_random_uuid(), 'LIC', 'Licences logicielles'),
  (gen_random_uuid(), 'GAR', 'Garanties et support constructeur'),
  (gen_random_uuid(), 'PRE', 'Prestations et services');
