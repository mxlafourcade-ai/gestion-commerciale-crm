-- AlterTable
ALTER TABLE "Activite" ADD COLUMN     "outlookEventId" TEXT,
ADD COLUMN     "teamsJoinUrl" TEXT;

-- CreateTable
CREATE TABLE "CompteMicrosoft" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "jetonRenouvellement" TEXT NOT NULL,
    "relieLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompteMicrosoft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtatConnexionMicrosoft" (
    "id" TEXT NOT NULL,
    "utilisateurId" TEXT NOT NULL,
    "verificateur" TEXT NOT NULL,
    "expire" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtatConnexionMicrosoft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CompteMicrosoft_utilisateurId_key" ON "CompteMicrosoft"("utilisateurId");

-- AddForeignKey
ALTER TABLE "CompteMicrosoft" ADD CONSTRAINT "CompteMicrosoft_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "Utilisateur"("id") ON DELETE CASCADE ON UPDATE CASCADE;
