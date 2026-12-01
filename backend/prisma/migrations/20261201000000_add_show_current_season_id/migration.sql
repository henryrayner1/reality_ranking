-- AlterTable
ALTER TABLE "Show" ADD COLUMN     "currentSeasonId" TEXT;

-- Backfill from the two fields this replaces (Season.isCurrent, then the
-- season numbered Show.currSeason, then the highest-numbered season).
-- Those columns are dropped by a later migration, once the code that no
-- longer reads them is deployed.
UPDATE "Show" AS sh
SET "currentSeasonId" = (
    SELECT s."id"
    FROM "Season" AS s
    WHERE s."showId" = sh."id"
    ORDER BY s."isCurrent" DESC, (s."seasonNumber" = sh."currSeason") DESC, s."seasonNumber" DESC
    LIMIT 1
);

-- CreateIndex
CREATE UNIQUE INDEX "Show_currentSeasonId_key" ON "Show"("currentSeasonId");

-- AddForeignKey
ALTER TABLE "Show" ADD CONSTRAINT "Show_currentSeasonId_fkey" FOREIGN KEY ("currentSeasonId") REFERENCES "Season"("id") ON DELETE SET NULL ON UPDATE CASCADE;
