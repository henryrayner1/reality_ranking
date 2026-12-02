-- AlterEnum
ALTER TYPE "EliminationType" ADD VALUE 'MURDERED';
ALTER TYPE "EliminationType" ADD VALUE 'BANISHED';

-- CreateEnum
CREATE TYPE "ShowFormat" AS ENUM ('STANDARD', 'TRAITORS');

-- CreateEnum
CREATE TYPE "Team" AS ENUM ('FAITHFUL', 'TRAITOR');

-- AlterTable
ALTER TABLE "Show" ADD COLUMN     "format" "ShowFormat" NOT NULL DEFAULT 'STANDARD';

-- AlterTable
ALTER TABLE "Contestant" ADD COLUMN     "recruitedEpisodeId" TEXT,
ADD COLUMN     "team" "Team";

-- AddForeignKey
ALTER TABLE "Contestant" ADD CONSTRAINT "Contestant_recruitedEpisodeId_fkey" FOREIGN KEY ("recruitedEpisodeId") REFERENCES "Episode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
