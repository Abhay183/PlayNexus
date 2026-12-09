-- CreateEnum
CREATE TYPE "LeagueSeasonStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "LeagueStage" AS ENUM ('LEAGUE', 'Q1', 'ELIM', 'Q2', 'FINAL');

-- CreateEnum
CREATE TYPE "LeagueMatchStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED');

-- CreateTable
CREATE TABLE "LeagueSeason" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "overs" INTEGER NOT NULL,
    "length" TEXT NOT NULL,
    "difficulty" "Difficulty" NOT NULL,
    "seed" TEXT NOT NULL,
    "engineVersion" INTEGER NOT NULL,
    "status" "LeagueSeasonStatus" NOT NULL DEFAULT 'ACTIVE',
    "championTeamId" TEXT,
    "awards" JSONB,
    "stats" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "LeagueSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueMatch" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "stage" "LeagueStage" NOT NULL,
    "matchday" INTEGER NOT NULL,
    "homeTeamId" TEXT NOT NULL,
    "awayTeamId" TEXT NOT NULL,
    "isUserMatch" BOOLEAN NOT NULL,
    "status" "LeagueMatchStatus" NOT NULL DEFAULT 'SCHEDULED',
    "state" JSONB,
    "result" JSONB,
    "scorecard" JSONB,
    "version" INTEGER NOT NULL DEFAULT 0,
    "lastBallAt" TIMESTAMP(3),
    "userBalls" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "LeagueMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeagueSeason_userId_status_idx" ON "LeagueSeason"("userId", "status");

-- CreateIndex
CREATE INDEX "LeagueMatch_seasonId_stage_matchday_idx" ON "LeagueMatch"("seasonId", "stage", "matchday");

-- AddForeignKey
ALTER TABLE "LeagueSeason" ADD CONSTRAINT "LeagueSeason_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueMatch" ADD CONSTRAINT "LeagueMatch_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "LeagueSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;
