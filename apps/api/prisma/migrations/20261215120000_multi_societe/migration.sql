-- Multi-société : chaque société a ses pièces, sa numérotation, ses règlements, sa comptabilité et son CRM ;
-- les référentiels clients, catalogue et stock peuvent être empruntés à une autre société (choix définitif).
-- Reprise : toutes les données existantes sont rattachées à la première société (créée si besoin),
-- et tous les utilisateurs existants y ont accès.

-- ---------- Société : code court et référentiels empruntés ----------
ALTER TABLE "Societe" ADD COLUMN "code" TEXT,
ADD COLUMN "clientsDeId" TEXT,
ADD COLUMN "catalogueDeId" TEXT,
ADD COLUMN "stockDeId" TEXT;

INSERT INTO "Societe" ("id", "raisonSociale", "createdAt")
SELECT gen_random_uuid()::text, 'Nouvelle société (à renseigner)', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Societe");

UPDATE "Societe" s SET "code" = CASE WHEN r.rang = 1 THEN 'PRINCIPALE' ELSE 'SOCIETE' || r.rang END
FROM (SELECT "id", row_number() OVER (ORDER BY "createdAt", "id") AS rang FROM "Societe") r
WHERE r."id" = s."id";

ALTER TABLE "Societe" ALTER COLUMN "code" SET NOT NULL;

-- ---------- Rattachement des lignes existantes à la première société ----------
-- La colonne est ajoutée avec la première société comme valeur par défaut (aucune ligne n'est réécrite,
-- donc les verrous des factures validées et des exports transmis ne sont pas sollicités), puis le défaut est retiré.
DO $$
DECLARE
  sid TEXT;
  t TEXT;
BEGIN
  SELECT "id" INTO sid FROM "Societe" ORDER BY "createdAt", "id" LIMIT 1;
  FOREACH t IN ARRAY ARRAY['Famille', 'Article', 'Depot', 'Compteur', 'PieceVente', 'OrdrePreparation', 'Reglement', 'ParametresComptables', 'ExportComptable', 'Opportunite', 'Activite']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN "societeId" TEXT NOT NULL DEFAULT %L', t, sid);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN "societeId" DROP DEFAULT', t);
  END LOOP;
END $$;

-- Journal d'audit : société active de l'action (vide pour l'historique ; hors empreinte, la chaîne est inchangée).
ALTER TABLE "JournalAudit" ADD COLUMN "societeId" TEXT;

-- Session : société active choisie par l'utilisateur.
ALTER TABLE "Session" ADD COLUMN "societeId" TEXT;

-- ---------- Numérotation séparée par société ----------
ALTER TABLE "Compteur" DROP CONSTRAINT "Compteur_pkey",
ADD CONSTRAINT "Compteur_pkey" PRIMARY KEY ("societeId", "cle");

-- ---------- Paramètres comptables : un par société ----------
ALTER TABLE "ParametresComptables" ALTER COLUMN "id" DROP DEFAULT;

-- ---------- Unicités par société ----------
DROP INDEX "Article_codeBarres_key";
DROP INDEX "Article_code_key";
DROP INDEX "Article_referenceNormalisee_key";
DROP INDEX "Depot_code_key";
DROP INDEX "ExportComptable_numero_key";
DROP INDEX "Famille_code_key";
DROP INDEX "OrdrePreparation_numero_key";
DROP INDEX "PieceVente_numero_key";

CREATE UNIQUE INDEX "Article_societeId_code_key" ON "Article"("societeId", "code");
CREATE UNIQUE INDEX "Article_societeId_referenceNormalisee_key" ON "Article"("societeId", "referenceNormalisee");
CREATE UNIQUE INDEX "Article_societeId_codeBarres_key" ON "Article"("societeId", "codeBarres");
CREATE UNIQUE INDEX "Depot_societeId_code_key" ON "Depot"("societeId", "code");
CREATE UNIQUE INDEX "ExportComptable_societeId_numero_key" ON "ExportComptable"("societeId", "numero");
CREATE UNIQUE INDEX "Famille_societeId_code_key" ON "Famille"("societeId", "code");
CREATE UNIQUE INDEX "OrdrePreparation_societeId_numero_key" ON "OrdrePreparation"("societeId", "numero");
CREATE UNIQUE INDEX "ParametresComptables_societeId_key" ON "ParametresComptables"("societeId");
CREATE UNIQUE INDEX "PieceVente_societeId_numero_key" ON "PieceVente"("societeId", "numero");
CREATE UNIQUE INDEX "Societe_code_key" ON "Societe"("code");

-- ---------- Accès des utilisateurs aux sociétés ----------
CREATE TABLE "_AccesSocietes" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_AccesSocietes_AB_pkey" PRIMARY KEY ("A","B")
);
CREATE INDEX "_AccesSocietes_B_index" ON "_AccesSocietes"("B");

INSERT INTO "_AccesSocietes" ("A", "B")
SELECT (SELECT "id" FROM "Societe" ORDER BY "createdAt", "id" LIMIT 1), u."id" FROM "Utilisateur" u;

-- ---------- Clés étrangères ----------
ALTER TABLE "Societe" ADD CONSTRAINT "Societe_clientsDeId_fkey" FOREIGN KEY ("clientsDeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Societe" ADD CONSTRAINT "Societe_catalogueDeId_fkey" FOREIGN KEY ("catalogueDeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Societe" ADD CONSTRAINT "Societe_stockDeId_fkey" FOREIGN KEY ("stockDeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Famille" ADD CONSTRAINT "Famille_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Article" ADD CONSTRAINT "Article_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Compteur" ADD CONSTRAINT "Compteur_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PieceVente" ADD CONSTRAINT "PieceVente_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Depot" ADD CONSTRAINT "Depot_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrdrePreparation" ADD CONSTRAINT "OrdrePreparation_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Reglement" ADD CONSTRAINT "Reglement_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ParametresComptables" ADD CONSTRAINT "ParametresComptables_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ExportComptable" ADD CONSTRAINT "ExportComptable_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Opportunite" ADD CONSTRAINT "Opportunite_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Activite" ADD CONSTRAINT "Activite_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "_AccesSocietes" ADD CONSTRAINT "_AccesSocietes_A_fkey" FOREIGN KEY ("A") REFERENCES "Societe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "_AccesSocietes" ADD CONSTRAINT "_AccesSocietes_B_fkey" FOREIGN KEY ("B") REFERENCES "Utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;
