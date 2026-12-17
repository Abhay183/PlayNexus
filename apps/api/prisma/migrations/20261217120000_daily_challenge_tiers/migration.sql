-- Daily challenges: a difficulty tier per challenge and a separate challenge streak per player.
CREATE TYPE "ChallengeTier" AS ENUM ('EASY', 'MEDIUM', 'HARD');

ALTER TABLE "DailyChallenge" ADD COLUMN "tier" "ChallengeTier" NOT NULL DEFAULT 'MEDIUM';

ALTER TABLE "UserStats" ADD COLUMN "challengeStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "bestChallengeStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastChallengeDate" DATE;

CREATE INDEX "ChallengeCompletion_userId_completedAt_idx" ON "ChallengeCompletion"("userId", "completedAt");
