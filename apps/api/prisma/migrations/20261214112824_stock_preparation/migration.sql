-- CreateEnum
CREATE TYPE "MotifMouvement" AS ENUM ('RECEPTION', 'PREPARATION', 'RETOUR', 'TRANSFERT', 'INVENTAIRE', 'CASSE');

-- CreateEnum
CREATE TYPE "StatutSerie" AS ENUM ('EN_STOCK', 'LIVRE', 'HORS_STOCK');

-- CreateEnum
CREATE TYPE "StatutPreparation" AS ENUM ('A_PREPARER', 'VALIDEE', 'ANNULEE');

-- CreateTable
CREATE TABLE "Depot" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Depot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MouvementStock" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motif" "MotifMouvement" NOT NULL,
    "articleId" TEXT NOT NULL,
    "depotId" TEXT NOT NULL,
    "quantite" DECIMAL(12,3) NOT NULL,
    "prixUnitaireHT" DECIMAL(12,4),
    "reference" TEXT,
    "fournisseurId" TEXT,
    "pieceId" TEXT,
    "preparationId" TEXT,
    "numeroSerieId" TEXT,
    "groupe" TEXT,
    "commentaire" TEXT,
    "utilisateur" TEXT NOT NULL,

    CONSTRAINT "MouvementStock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumeroSerie" (
    "id" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "statut" "StatutSerie" NOT NULL DEFAULT 'EN_STOCK',
    "depotId" TEXT,
    "dateEntree" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateSortie" TIMESTAMP(3),
    "clientId" TEXT,
    "pieceId" TEXT,
    "finGarantie" TIMESTAMP(3),

    CONSTRAINT "NumeroSerie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrdrePreparation" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "statut" "StatutPreparation" NOT NULL DEFAULT 'A_PREPARER',
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dateValidation" TIMESTAMP(3),
    "commandeId" TEXT NOT NULL,
    "depotId" TEXT NOT NULL,
    "commentaire" TEXT,

    CONSTRAINT "OrdrePreparation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LignePreparation" (
    "id" TEXT NOT NULL,
    "preparationId" TEXT NOT NULL,
    "lignePieceId" TEXT NOT NULL,
    "articleId" TEXT NOT NULL,
    "quantiteDemandee" DECIMAL(12,3) NOT NULL,
    "quantitePreparee" DECIMAL(12,3) NOT NULL DEFAULT 0,

    CONSTRAINT "LignePreparation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LignePreparationSerie" (
    "ligneId" TEXT NOT NULL,
    "numeroSerieId" TEXT NOT NULL,

    CONSTRAINT "LignePreparationSerie_pkey" PRIMARY KEY ("ligneId","numeroSerieId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Depot_code_key" ON "Depot"("code");

-- CreateIndex
CREATE UNIQUE INDEX "NumeroSerie_articleId_numero_key" ON "NumeroSerie"("articleId", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "OrdrePreparation_numero_key" ON "OrdrePreparation"("numero");

-- AddForeignKey
ALTER TABLE "MouvementStock" ADD CONSTRAINT "MouvementStock_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementStock" ADD CONSTRAINT "MouvementStock_depotId_fkey" FOREIGN KEY ("depotId") REFERENCES "Depot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementStock" ADD CONSTRAINT "MouvementStock_numeroSerieId_fkey" FOREIGN KEY ("numeroSerieId") REFERENCES "NumeroSerie"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumeroSerie" ADD CONSTRAINT "NumeroSerie_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumeroSerie" ADD CONSTRAINT "NumeroSerie_depotId_fkey" FOREIGN KEY ("depotId") REFERENCES "Depot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdrePreparation" ADD CONSTRAINT "OrdrePreparation_commandeId_fkey" FOREIGN KEY ("commandeId") REFERENCES "PieceVente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdrePreparation" ADD CONSTRAINT "OrdrePreparation_depotId_fkey" FOREIGN KEY ("depotId") REFERENCES "Depot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePreparation" ADD CONSTRAINT "LignePreparation_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "OrdrePreparation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePreparation" ADD CONSTRAINT "LignePreparation_lignePieceId_fkey" FOREIGN KEY ("lignePieceId") REFERENCES "LignePiece"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePreparation" ADD CONSTRAINT "LignePreparation_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePreparationSerie" ADD CONSTRAINT "LignePreparationSerie_ligneId_fkey" FOREIGN KEY ("ligneId") REFERENCES "LignePreparation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LignePreparationSerie" ADD CONSTRAINT "LignePreparationSerie_numeroSerieId_fkey" FOREIGN KEY ("numeroSerieId") REFERENCES "NumeroSerie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Dépôt de départ (un second dépôt pourra être ajouté depuis l'application).
INSERT INTO "Depot" ("id", "code", "libelle") VALUES (gen_random_uuid(), 'PRINCIPAL', 'Dépôt principal');

-- Les mouvements de stock ne se modifient ni ne se suppriment : le stock en découle.
CREATE FUNCTION mouvement_stock_immuable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Un mouvement de stock ne peut être ni modifié ni supprimé : passez un mouvement correctif.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER mouvement_stock_immuable
  BEFORE UPDATE OR DELETE ON "MouvementStock"
  FOR EACH ROW EXECUTE FUNCTION mouvement_stock_immuable();
