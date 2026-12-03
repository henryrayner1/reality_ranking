-- AlterTable
ALTER TABLE "Episode" ADD COLUMN     "murderCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Prediction" ADD COLUMN     "murderIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
