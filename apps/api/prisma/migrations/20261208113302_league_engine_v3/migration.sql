-- NPL engine v3: league-only difficulty enum (adds BEGINNER / LEGEND), points rule, tie rule and match conditions per season.
-- The difficulty column is converted in place (EASY / NORMAL / HARD keep their values) – no data is dropped.

-- CreateEnum
CREATE TYPE "LeagueDifficulty" AS ENUM ('BEGINNER', 'EASY', 'NORMAL', 'HARD', 'LEGEND');

-- AlterTable
ALTER TABLE "LeagueSeason" ADD COLUMN     "conditions" JSONB,
ADD COLUMN     "conditionsMode" TEXT NOT NULL DEFAULT 'RANDOM',
ADD COLUMN     "pointsRule" JSONB,
ADD COLUMN     "tieRule" TEXT NOT NULL DEFAULT 'SUPER_OVER';

ALTER TABLE "LeagueSeason" ALTER COLUMN "difficulty" TYPE "LeagueDifficulty" USING ("difficulty"::text::"LeagueDifficulty");
