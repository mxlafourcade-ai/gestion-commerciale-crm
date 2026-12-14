-- AlterTable
ALTER TABLE "Famille" ADD COLUMN     "compteVente" TEXT;

-- AlterTable
ALTER TABLE "Tiers" ADD COLUMN     "compteComptable" TEXT;

-- CreateTable
CREATE TABLE "ParametresComptables" (
    "id" TEXT NOT NULL DEFAULT 'PRINCIPAL',
    "journalVentes" TEXT NOT NULL DEFAULT 'VT',
    "libelleJournalVentes" TEXT NOT NULL DEFAULT 'Ventes',
    "compteCollectifClients" TEXT NOT NULL DEFAULT '411000',
    "comptesVente" JSONB NOT NULL,
    "compteEcoParticipation" TEXT NOT NULL DEFAULT '707000',
    "comptesTva" JSONB NOT NULL,
    "tresorerie" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ParametresComptables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportComptable" (
    "id" TEXT NOT NULL,
    "numero" TEXT NOT NULL,
    "du" TIMESTAMP(3) NOT NULL,
    "au" TIMESTAMP(3) NOT NULL,
    "utilisateur" TEXT NOT NULL,
    "nbEcritures" INTEGER NOT NULL,
    "totalDebit" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportComptable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElementExport" (
    "id" TEXT NOT NULL,
    "exportId" TEXT NOT NULL,
    "pieceId" TEXT,
    "reglementId" TEXT,

    CONSTRAINT "ElementExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExportComptable_numero_key" ON "ExportComptable"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "ElementExport_pieceId_key" ON "ElementExport"("pieceId");

-- CreateIndex
CREATE UNIQUE INDEX "ElementExport_reglementId_key" ON "ElementExport"("reglementId");

-- AddForeignKey
ALTER TABLE "ElementExport" ADD CONSTRAINT "ElementExport_exportId_fkey" FOREIGN KEY ("exportId") REFERENCES "ExportComptable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementExport" ADD CONSTRAINT "ElementExport_pieceId_fkey" FOREIGN KEY ("pieceId") REFERENCES "PieceVente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementExport" ADD CONSTRAINT "ElementExport_reglementId_fkey" FOREIGN KEY ("reglementId") REFERENCES "Reglement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Paramétrage par défaut (plan comptable général) : à ajuster avec la comptabilité du Groupe.
INSERT INTO "ParametresComptables" ("id", "comptesVente", "comptesTva", "tresorerie", "updatedAt") VALUES (
  'PRINCIPAL',
  '{"STOCKE":"707000","LICENCE":"707000","SERVICE":"706000","FORFAIT":"706000","GARANTIE":"706000","ABONNEMENT":"706000","LIBRE":"707000"}',
  '{"20":"445712","10":"445711","5.5":"445710","2.1":"445713"}',
  '{"VIREMENT":{"journal":"BQ","libelleJournal":"Banque","compte":"512000"},"PRELEVEMENT":{"journal":"BQ","libelleJournal":"Banque","compte":"512000"},"CARTE":{"journal":"BQ","libelleJournal":"Banque","compte":"512000"},"CHEQUE":{"journal":"BQ","libelleJournal":"Banque","compte":"511200"},"ESPECES":{"journal":"CA","libelleJournal":"Caisse","compte":"530000"}}',
  CURRENT_TIMESTAMP
);

-- Un lot exporté ne se modifie ni ne se supprime : la comptabilité l'a reçu.
CREATE FUNCTION export_immuable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Un export comptable transmis ne peut être ni modifié ni supprimé.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER export_comptable_immuable BEFORE UPDATE OR DELETE ON "ExportComptable" FOR EACH ROW EXECUTE FUNCTION export_immuable();
CREATE TRIGGER element_export_immuable BEFORE UPDATE OR DELETE ON "ElementExport" FOR EACH ROW EXECUTE FUNCTION export_immuable();
