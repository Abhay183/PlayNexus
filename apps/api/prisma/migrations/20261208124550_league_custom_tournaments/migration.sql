-- AlterEnum
ALTER TYPE "LeagueStage" ADD VALUE 'KO';

-- AlterTable
ALTER TABLE "LeagueMatch" ADD COLUMN     "group" TEXT,
ADD COLUMN     "round" INTEGER,
ADD COLUMN     "slot" INTEGER;

-- AlterTable
ALTER TABLE "LeagueSeason" ADD COLUMN     "format" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'SEASON',
ADD COLUMN     "name" TEXT,
ADD COLUMN     "structure" JSONB;

-- CreateIndex
CREATE INDEX "LeagueSeason_userId_kind_status_idx" ON "LeagueSeason"("userId", "kind", "status");
