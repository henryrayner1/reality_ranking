-- AlterTable
ALTER TABLE "Episode" ADD COLUMN     "lengthMinutes" INTEGER;

-- AlterTable
ALTER TABLE "Show" ADD COLUMN     "episodeLengthMinutes" INTEGER NOT NULL DEFAULT 60;
