-- Replaced by "Show"."currentSeasonId" (migration 20261201000000).

-- AlterTable
ALTER TABLE "Season" DROP COLUMN "isCurrent";

-- AlterTable
ALTER TABLE "Show" DROP COLUMN "currSeason";
