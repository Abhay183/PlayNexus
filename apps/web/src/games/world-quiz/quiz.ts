import { CONTINENT_NAME, COUNTRIES, LANDMARKS, PHYSICAL, type Continent, type Country, type PhysCat, type Tier } from "./data";

export type QType = "capital" | "reverse" | "continent" | "landmark" | PhysCat;
export type Level = "EASY" | "NORMAL" | "HARD";

export interface Question {
  type: QType;
  chip: string;
  /** Prompt; text wrapped in **double asterisks** is the highlighted subject. */
  prompt: string;
  options: string[];
  answer: number;
  /** "Did you know" line shown after answering. */
  fact: string;
  /** Subject key, used to avoid asking about the same thing twice in one run. */
  key: string;
}

export const CHIP: Record<QType, string> = {
  capital: "Capital", reverse: "Reverse capital", continent: "Continent", landmark: "Landmark",
  ocean: "Oceans & seas", river: "Rivers & falls", mountain: "Mountains", desert: "Deserts", lake: "Lakes",
};

export const LEVEL: Record<Level, { tier: Tier; options: number; seconds: number }> = {
  EASY: { tier: 1, options: 4, seconds: 20 },
  NORMAL: { tier: 2, options: 4, seconds: 15 },
  HARD: { tier: 3, options: 6, seconds: 10 },
};

export const ROUNDS = 12;

type Rng = () => number;

export function shuffle<T>(arr: readonly T[], rnd: Rng = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Take up to n unique strings from the candidate lists in priority order, skipping `exclude`. */
function take(n: number, exclude: Set<string>, ...lists: string[][]): string[] {
  const out: string[] = [];
  for (const list of lists) {
    for (const s of list) {
      if (out.length >= n) return out;
      if (!exclude.has(s) && !out.includes(s)) out.push(s);
    }
  }
  return out;
}

function build(type: QType, prompt: string, correct: string, wrong: string[], fact: string, key: string, rnd: Rng): Question {
  const options = shuffle([correct, ...wrong], rnd);
  return { type, chip: CHIP[type], prompt, options, answer: options.indexOf(correct), fact, key };
}

const WITH_CAPITAL = COUNTRIES.filter((c): c is Country & { c: string } => !!c.c);
const cont = (k: Continent) => CONTINENT_NAME[k];
/** Country name as used mid-sentence ("the Philippines"). */
const ref = (c: Country) => (c.the ? `the ${c.n}` : c.n);
const refBold = (c: Country) => (c.the ? `the **${c.n}**` : `**${c.n}**`);

function capitalFact(c: Country & { c: string }): string {
  const base = c.x ? `${c.c} is the capital of ${ref(c)}.` : `${c.c} is the capital of ${ref(c)}, in ${cont(c.k)}.`;
  return c.note ? `${base} ${c.note}` : base;
}

function capitalQ(c: Country & { c: string }, lv: Level, rnd: Rng): Question {
  const { options, tier } = LEVEL[lv];
  const n = options - 1;
  const decoys = shuffle(c.decoys ?? [], rnd).slice(0, lv === "HARD" ? 2 : 1);
  const near = shuffle(WITH_CAPITAL.filter((o) => o !== c && o.k === c.k && o.t <= Math.min(3, tier + 1)).map((o) => o.c), rnd);
  const sameCont = shuffle(WITH_CAPITAL.filter((o) => o !== c && o.k === c.k).map((o) => o.c), rnd);
  const any = shuffle(WITH_CAPITAL.filter((o) => o !== c).map((o) => o.c), rnd);
  const wrong = take(n, new Set([c.c]), decoys, near, sameCont, any);
  return build("capital", `What is the capital of ${refBold(c)}?`, c.c, wrong, capitalFact(c), c.n, rnd);
}

function reverseQ(c: Country & { c: string }, lv: Level, rnd: Rng): Question {
  const { options, tier } = LEVEL[lv];
  const near = shuffle(WITH_CAPITAL.filter((o) => o !== c && o.k === c.k && o.t <= Math.min(3, tier + 1)).map((o) => o.n), rnd);
  const sameCont = shuffle(WITH_CAPITAL.filter((o) => o !== c && o.k === c.k).map((o) => o.n), rnd);
  const any = shuffle(WITH_CAPITAL.filter((o) => o !== c).map((o) => o.n), rnd);
  const wrong = take(options - 1, new Set([c.n]), near, sameCont, any);
  return build("reverse", `**${c.c}** is the capital of which country?`, c.n, wrong, capitalFact(c), c.n, rnd);
}

function continentQ(c: Country, lv: Level, rnd: Rng): Question {
  const all = Object.keys(CONTINENT_NAME) as Continent[];
  const wrong = shuffle(all.filter((k) => k !== c.k), rnd).slice(0, LEVEL[lv].options - 1).map(cont);
  const name = ref(c).charAt(0).toUpperCase() + ref(c).slice(1);
  const fact = c.c ? `${name} is in ${cont(c.k)}; its capital is ${c.c}.` : `${name} is in ${cont(c.k)}.`;
  return build("continent", `Which continent is ${refBold(c)} in?`, cont(c.k), wrong, fact, c.n, rnd);
}

function landmarkQ(l: (typeof LANDMARKS)[number], lv: Level, rnd: Rng): Question {
  const { options, tier } = LEVEL[lv];
  const home = COUNTRIES.find((c) => c.n === l.country);
  if (!home) throw new Error(`Unknown landmark country ${l.country}`);
  const excl = new Set([l.country, ...(l.avoid ?? [])]);
  const pool = COUNTRIES.filter((c) => !excl.has(c.n));
  const near = shuffle(pool.filter((c) => c.k === home.k && c.t <= Math.min(3, tier + 1)).map((c) => c.n), rnd);
  const sameCont = shuffle(pool.filter((c) => c.k === home.k).map((c) => c.n), rnd);
  const any = shuffle(pool.filter((c) => c.t <= 2).map((c) => c.n), rnd);
  const wrong = take(options - 1, excl, near, sameCont, any);
  const name = l.name.charAt(0).toUpperCase() + l.name.slice(1);
  const fact = l.fact.startsWith("It ") ? `${name} ${l.fact.slice(3)}` : l.fact;
  return build("landmark", `In which country is **${l.name}**?`, l.country, wrong, fact, `lm:${l.name}`, rnd);
}

function physicalQ(p: (typeof PHYSICAL)[number], lv: Level, rnd: Rng): Question {
  const wrong = shuffle(p.d, rnd).slice(0, LEVEL[lv].options - 1);
  return build(p.cat, p.q, p.a, wrong, p.fact, `ph:${p.id}`, rnd);
}

type Slot = "capital" | "reverse" | "continent" | "landmark" | "physical";
const PLAN: Slot[] = ["capital", "capital", "capital", "reverse", "reverse", "continent", "landmark", "landmark", "physical", "physical", "physical", "physical"];

/** Shuffle the round plan so the same kind of question never appears twice in a row. */
function planOrder(rnd: Rng): Slot[] {
  for (let tries = 0; tries < 200; tries++) {
    const p = shuffle(PLAN, rnd);
    if (p.every((s, i) => i === 0 || s !== p[i - 1])) return p;
  }
  return shuffle(PLAN, rnd);
}

/** Generate one full run of ROUNDS questions for a difficulty level. */
export function makeRun(lv: Level, rnd: Rng = Math.random): Question[] {
  const tier = LEVEL[lv].tier;
  const usedKeys = new Set<string>();
  const usedAnswers = new Set<string>();
  const capPool = shuffle(WITH_CAPITAL.filter((c) => c.t <= tier), rnd);
  const contPool = shuffle(COUNTRIES.filter((c) => !c.x && c.t <= tier), rnd);
  const lmPool = shuffle(LANDMARKS.filter((l) => l.t <= tier), rnd);
  // Physical facts: rotate through categories so a run covers several kinds.
  const phys = shuffle(PHYSICAL.filter((p) => p.t <= tier), rnd);
  const cats = shuffle([...new Set(phys.map((p) => p.cat))], rnd);
  let catIdx = 0;

  const next = <T>(pool: T[], keyOf: (t: T) => string, answerOf: (t: T) => string | null): T => {
    const i = pool.findIndex((t) => !usedKeys.has(keyOf(t)) && (answerOf(t) === null || !usedAnswers.has(answerOf(t)!)));
    const item = pool.splice(i >= 0 ? i : 0, 1)[0];
    usedKeys.add(keyOf(item));
    const a = answerOf(item);
    if (a) usedAnswers.add(a);
    return item;
  };

  return planOrder(rnd).map((slot) => {
    switch (slot) {
      case "capital": { const c = next(capPool, (x) => x.n, (x) => x.c); return capitalQ(c, lv, rnd); }
      case "reverse": { const c = next(capPool, (x) => x.n, (x) => x.n); return reverseQ(c, lv, rnd); }
      case "continent": { const c = next(contPool, (x) => x.n, () => null); return continentQ(c, lv, rnd); }
      case "landmark": { const l = next(lmPool, (x) => `lm:${x.name}`, (x) => x.country); return landmarkQ(l, lv, rnd); }
      case "physical": {
        const cat = cats[catIdx++ % cats.length];
        const ofCat = phys.filter((p) => p.cat === cat);
        const pool = ofCat.length ? ofCat : phys;
        const p = next(pool, (x) => `ph:${x.id}`, (x) => x.a);
        phys.splice(phys.indexOf(p), 1);
        return physicalQ(p, lv, rnd);
      }
    }
  });
}
