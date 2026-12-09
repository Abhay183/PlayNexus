-- CreateEnum
CREATE TYPE "HistImportStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'NOOP');

-- CreateTable
CREATE TABLE "HistImport" (
    "id" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sha256" TEXT,
    "byteSize" INTEGER,
    "fileCount" INTEGER,
    "status" "HistImportStatus" NOT NULL DEFAULT 'RUNNING',
    "trigger" TEXT NOT NULL,
    "triggeredById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "matchesSeen" INTEGER NOT NULL DEFAULT 0,
    "matchesCreated" INTEGER NOT NULL DEFAULT 0,
    "matchesUpdated" INTEGER NOT NULL DEFAULT 0,
    "matchesUnchanged" INTEGER NOT NULL DEFAULT 0,
    "matchesSkipped" INTEGER NOT NULL DEFAULT 0,
    "failures" JSONB,
    "errorSummary" TEXT,
    "dataVersion" TEXT,
    "licence" TEXT NOT NULL,

    CONSTRAINT "HistImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistPlayer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "HistPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistMatch" (
    "id" INTEGER NOT NULL,
    "season" INTEGER NOT NULL,
    "seasonLabel" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "dates" TEXT[],
    "venue" TEXT NOT NULL,
    "city" TEXT,
    "team1" TEXT NOT NULL,
    "team2" TEXT NOT NULL,
    "tossWinner" TEXT,
    "tossDecision" TEXT,
    "resultType" TEXT NOT NULL,
    "winner" TEXT,
    "marginRuns" INTEGER,
    "marginWickets" INTEGER,
    "method" TEXT,
    "eliminator" TEXT,
    "stage" TEXT,
    "matchNumber" INTEGER,
    "playerOfMatch" TEXT[],
    "playerOfMatchIds" TEXT[],
    "oversLimit" INTEGER NOT NULL,
    "ballsPerOver" INTEGER NOT NULL,
    "dataVersion" TEXT NOT NULL,
    "revision" INTEGER,
    "contentHash" TEXT NOT NULL,
    "importId" TEXT NOT NULL,

    CONSTRAINT "HistMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistInnings" (
    "id" TEXT NOT NULL,
    "matchId" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "team" TEXT NOT NULL,
    "bowlingTeam" TEXT NOT NULL,
    "superOver" BOOLEAN NOT NULL DEFAULT false,
    "runs" INTEGER NOT NULL,
    "wickets" INTEGER NOT NULL,
    "legalBalls" INTEGER NOT NULL,
    "allOut" BOOLEAN NOT NULL,
    "extras" JSONB NOT NULL,
    "targetRuns" INTEGER,
    "targetBalls" INTEGER,
    "overs" JSONB NOT NULL,
    "fow" JSONB NOT NULL,
    "partnerships" JSONB NOT NULL,
    "didNotBat" TEXT[],
    "absentHurt" TEXT[],
    "balls" JSONB NOT NULL,

    CONSTRAINT "HistInnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistBatting" (
    "id" TEXT NOT NULL,
    "matchId" INTEGER NOT NULL,
    "season" INTEGER NOT NULL,
    "inningsNo" INTEGER NOT NULL,
    "superOver" BOOLEAN NOT NULL,
    "team" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "balls" INTEGER NOT NULL,
    "fours" INTEGER NOT NULL,
    "sixes" INTEGER NOT NULL,
    "out" BOOLEAN NOT NULL,
    "dismissal" TEXT,
    "dismissalText" TEXT NOT NULL,
    "ballsTo50" INTEGER,
    "ballsTo100" INTEGER,

    CONSTRAINT "HistBatting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistBowling" (
    "id" TEXT NOT NULL,
    "matchId" INTEGER NOT NULL,
    "season" INTEGER NOT NULL,
    "inningsNo" INTEGER NOT NULL,
    "superOver" BOOLEAN NOT NULL,
    "team" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "balls" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "wickets" INTEGER NOT NULL,
    "maidens" INTEGER NOT NULL,
    "dots" INTEGER NOT NULL,
    "fours" INTEGER NOT NULL,
    "sixes" INTEGER NOT NULL,
    "wides" INTEGER NOT NULL,
    "noballs" INTEGER NOT NULL,

    CONSTRAINT "HistBowling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistFielding" (
    "id" TEXT NOT NULL,
    "matchId" INTEGER NOT NULL,
    "season" INTEGER NOT NULL,
    "team" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "catches" INTEGER NOT NULL,
    "stumpings" INTEGER NOT NULL,
    "runOuts" INTEGER NOT NULL,

    CONSTRAINT "HistFielding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistAppearance" (
    "matchId" INTEGER NOT NULL,
    "playerId" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "season" INTEGER NOT NULL,

    CONSTRAINT "HistAppearance_pkey" PRIMARY KEY ("matchId","playerId")
);

-- CreateIndex
CREATE INDEX "HistImport_status_finishedAt_idx" ON "HistImport"("status", "finishedAt");

-- CreateIndex
CREATE INDEX "HistPlayer_name_idx" ON "HistPlayer"("name");

-- CreateIndex
CREATE INDEX "HistMatch_season_startDate_idx" ON "HistMatch"("season", "startDate");

-- CreateIndex
CREATE INDEX "HistMatch_team1_idx" ON "HistMatch"("team1");

-- CreateIndex
CREATE INDEX "HistMatch_team2_idx" ON "HistMatch"("team2");

-- CreateIndex
CREATE INDEX "HistMatch_venue_idx" ON "HistMatch"("venue");

-- CreateIndex
CREATE UNIQUE INDEX "HistInnings_matchId_number_key" ON "HistInnings"("matchId", "number");

-- CreateIndex
CREATE INDEX "HistBatting_matchId_inningsNo_idx" ON "HistBatting"("matchId", "inningsNo");

-- CreateIndex
CREATE INDEX "HistBatting_playerId_idx" ON "HistBatting"("playerId");

-- CreateIndex
CREATE INDEX "HistBatting_season_idx" ON "HistBatting"("season");

-- CreateIndex
CREATE INDEX "HistBowling_matchId_inningsNo_idx" ON "HistBowling"("matchId", "inningsNo");

-- CreateIndex
CREATE INDEX "HistBowling_playerId_idx" ON "HistBowling"("playerId");

-- CreateIndex
CREATE INDEX "HistBowling_season_idx" ON "HistBowling"("season");

-- CreateIndex
CREATE INDEX "HistFielding_playerId_idx" ON "HistFielding"("playerId");

-- CreateIndex
CREATE INDEX "HistFielding_season_idx" ON "HistFielding"("season");

-- CreateIndex
CREATE INDEX "HistAppearance_playerId_idx" ON "HistAppearance"("playerId");

-- CreateIndex
CREATE INDEX "HistAppearance_season_team_idx" ON "HistAppearance"("season", "team");

-- AddForeignKey
ALTER TABLE "HistMatch" ADD CONSTRAINT "HistMatch_importId_fkey" FOREIGN KEY ("importId") REFERENCES "HistImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistInnings" ADD CONSTRAINT "HistInnings_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "HistMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistBatting" ADD CONSTRAINT "HistBatting_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "HistMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistBowling" ADD CONSTRAINT "HistBowling_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "HistMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistFielding" ADD CONSTRAINT "HistFielding_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "HistMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistAppearance" ADD CONSTRAINT "HistAppearance_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "HistMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
