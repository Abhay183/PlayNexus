import "../src/load-env"; // load apps/api/.env before reading SEED_* variables
/**
 * Idempotent seed: categories, the game catalogue (from each game's meta.json in
 * apps/web/src/games), achievements, platform settings and a super-admin account.
 * Creates NO fake users, scores, plays or ratings.
 */
import { PrismaClient, Prisma } from "@prisma/client";
import * as argon2 from "argon2";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { ACHIEVEMENTS } from "../src/progression/achievements";
import { CATEGORIES } from "./categories";

const prisma = new PrismaClient();
const GAMES_DIR = join(__dirname, "../../web/src/games");
const FEATURED = new Set(["highway-racer", "space-shooter", "tic-tac-toe", "merge-2048", "endless-runner"]);

interface GameMeta {
  moduleKey: string; slug: string; title: string; shortDescription: string; description: string; instructions: string;
  controls: { action: string; keys: string }[]; categories: string[]; difficulty: "EASY" | "NORMAL" | "HARD";
  accentColor: string; multiplayer: boolean; singlePlayer?: boolean; scoreOrder: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
  maxScore: number | null; maxScorePerSecond: number | null; minSessionSec: number;
  client: { touchControls: string };
}

function readMetas(): GameMeta[] {
  return readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(GAMES_DIR, d.name, "meta.json")))
    .map((d) => JSON.parse(readFileSync(join(GAMES_DIR, d.name, "meta.json"), "utf8")) as GameMeta);
}

const OVERWRITE = process.env.SEED_OVERWRITE_GAMES === "true";

async function main() {
  for (const [i, c] of CATEGORIES.entries()) {
    await prisma.gameCategory.upsert({ where: { slug: c.slug }, create: { ...c, sortOrder: i }, update: { ...c, sortOrder: i } });
  }
  const cats = new Map((await prisma.gameCategory.findMany()).map((c) => [c.slug, c.id]));

  const metas = readMetas();
  for (const m of metas) {
    if (m.shortDescription.length > 160) throw new Error(`${m.moduleKey}: shortDescription > 160 chars`);
    const unknown = m.categories.filter((c) => !cats.has(c));
    if (unknown.length) throw new Error(`${m.moduleKey}: unknown categories ${unknown.join(", ")}`);
    const categories = m.multiplayer && !m.categories.includes("multiplayer") ? [...m.categories, "multiplayer"] : m.categories;
    // Fields the code owns: always synced from meta.json.
    const codeOwned = {
      controls: m.controls as unknown as Prisma.InputJsonValue, moduleKey: m.moduleKey, multiplayer: m.multiplayer,
      singlePlayer: m.singlePlayer ?? true, supportsTouch: true, supportsKeyboard: true, engine: "canvas", scoreOrder: m.scoreOrder,
    };
    // Fields admins can edit in /admin/games: set on create, then left alone so a re-seed never
    // silently reverts an admin's change. SEED_OVERWRITE_GAMES=true forces a resync from meta.json.
    const editable = {
      title: m.title, shortDescription: m.shortDescription, description: m.description, instructions: m.instructions,
      difficulty: m.difficulty, thumbnailUrl: `/games/${m.moduleKey}/thumb.svg`, accentColor: m.accentColor,
      maxScore: m.maxScore, maxScorePerSecond: m.maxScorePerSecond, minSessionSec: m.minSessionSec,
    };
    const existing = await prisma.game.findUnique({ where: { slug: m.slug }, select: { id: true } });
    const game = existing
      ? await prisma.game.update({ where: { slug: m.slug }, data: OVERWRITE ? { ...codeOwned, ...editable } : codeOwned })
      : await prisma.game.create({ data: { slug: m.slug, ...codeOwned, ...editable, featured: FEATURED.has(m.moduleKey), status: "ACTIVE" } });
    if (!existing || OVERWRITE) {
      await prisma.gameOnCategory.deleteMany({ where: { gameId: game.id } });
      await prisma.gameOnCategory.createMany({ data: categories.map((slug, idx) => ({ gameId: game.id, categoryId: cats.get(slug)!, primary: idx === 0 })) });
    }
    console.log(`${existing ? (OVERWRITE ? "resynced" : "synced code fields") : "created"}: ${m.slug}`);
  }

  for (const a of ACHIEVEMENTS) {
    await prisma.achievement.upsert({ where: { code: a.code }, create: { ...a }, update: { ...a } });
  }

  await prisma.platformSetting.upsert({
    where: { key: "homepage" },
    create: { key: "homepage", value: { heroGameSlug: null, banner: null } },
    update: {},
  });

  const email = (process.env.SEED_ADMIN_EMAIL ?? "").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "";
  if (email && password) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      await prisma.user.create({
        data: {
          email, username: "admin", role: "SUPER_ADMIN", emailVerifiedAt: new Date(),
          passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
          profile: { create: { displayName: "PlayNexus Admin" } }, stats: { create: {} },
        },
      });
      console.log(`Created super admin ${email} – change the password after first login.`);
    }
  }
  console.log(`Seeded ${CATEGORIES.length} categories, ${metas.length} games, ${ACHIEVEMENTS.length} achievements.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
