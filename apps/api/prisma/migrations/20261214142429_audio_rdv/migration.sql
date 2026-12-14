-- AlterTable
ALTER TABLE "SessionRDV" ADD COLUMN     "audioDeposeLe" TIMESTAMP(3),
ADD COLUMN     "audioFichier" TEXT,
ADD COLUMN     "audioPurgeLe" TIMESTAMP(3);
