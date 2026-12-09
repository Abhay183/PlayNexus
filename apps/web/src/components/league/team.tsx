/**
 * Franchise presentation helpers: readable team colours on the dark theme, crests, name chips.
 * Data-driven: teams come from the dataset in scope (useLeague) or are passed in directly.
 * Crests are generated from each team's own colours + a monogram (the built-in fictional teams
 * keep their original emblems); no external art and no logo uploads in this stage.
 */
import { TEAMS as BUILT_IN_TEAMS, type Team } from "@/league/engine";
import { cn } from "@/lib/format";
import { useMaybeLeague } from "./league-data";

const CARD_BG = "#171D2E";

function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** A team colour that reads on dark cards (≥ 4.5:1 for text): primary, else accent, else secondary. */
export function teamInk(team: Team | undefined): string {
  if (!team) return "#F7F8FC";
  const { primary, accent, secondary } = team.colors;
  for (const c of [primary, accent, secondary]) if (contrast(c, CARD_BG) >= 4.5) return c;
  // None reads well: lighten the best candidate towards white until it reaches 4.5:1.
  let c = [primary, accent, secondary].filter((x) => /^#[0-9a-f]{6}$/i.test(x)).sort((a, b) => contrast(b, CARD_BG) - contrast(a, CARD_BG))[0] ?? "#F7F8FC";
  for (let i = 0; i < 10 && contrast(c, CARD_BG) < 4.5; i++) c = lighten(c, 0.15);
  return c;
}

function lighten(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * f).toString(16).padStart(2, "0")).join("")}`;
}

/** A team colour for non-text marks (bars, borders) – ≥ 3:1 on dark cards. */
export function teamMark(team: Team | undefined): string {
  if (!team) return "#805CFF";
  const { primary, accent, secondary } = team.colors;
  for (const c of [primary, accent, secondary]) if (contrast(c, CARD_BG) >= 3) return c;
  return teamInk(team);
}

/** 1 → "1st", 2 → "2nd", 11 → "11th" … */
export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}


/* ------------------------------------------------------------------ crest emblems (original) */

const EMBLEMS: Record<string, string> = {
  // comet: head + sweeping tail
  comets: "M62 34a9 9 0 1 1-12.7 12.7L22 58l20-21.5L33 33l14 3.5A9 9 0 0 1 62 34Z",
  // drop over waves
  monsoons: "M50 18c8 12 13 19 13 26a13 13 0 0 1-26 0c0-7 5-14 13-26ZM24 64c6-5 11-5 17 0s11 5 17 0 11-5 17 0v5c-6-5-11-5-17 0s-11 5-17 0-11-5-17 0Z",
  // broken star
  mavericks: "M50 16l7 18 19 1-15 12 5 19-16-11-16 11 5-19-15-12 19-1Z",
  // three claw slashes
  cheetahs: "M30 22c6 14 10 28 9 44l-5 2c1-16-2-30-9-44ZM48 18c5 16 7 32 5 50l-5 1c2-18 0-34-5-50ZM67 22c3 14 3 28-1 44l-5-1c4-16 4-30 1-43Z",
  // shell with pearl
  pearls: "M50 28a10 10 0 1 1 0 20 10 10 0 0 1 0-20ZM22 52c8 14 20 20 28 20s20-6 28-20c-6 4-14 6-28 6s-22-2-28-6Z",
  // sun over dunes
  nomads: "M50 22a12 12 0 1 1 0 24 12 12 0 0 1 0-24ZM20 66c10-10 20-12 30-6 10-8 20-8 30 2v6H20Z",
  // lightning
  tempest: "M56 14 30 50h16l-6 34 28-40H52Z",
  // rhino horn
  rhinos: "M28 66c4-16 14-30 32-42l-4 18 14 4c-10 12-24 20-42 20Z",
  // crescent + star
  lunars: "M56 18a26 26 0 1 0 18 40A21 21 0 1 1 56 18ZM70 26l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1Z",
  // kite diamond with tail
  kites: "M50 14l18 26-18 26-18-26ZM50 66c-4 4 4 8 0 12s4 8 0 10",
};

/** The original emblem only for the built-in fictional teams (same id AND name); everyone else gets a monogram. */
function emblemFor(t: Team): string | null {
  const orig = BUILT_IN_TEAMS.find((b) => b.id === t.id);
  return orig && orig.name === t.name ? EMBLEMS[t.id] ?? null : null;
}

/** "Harbour City Hawks" → "HH" (first letters of the last two words; one word → first two letters). */
export function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[words.length - 2][0] + words[words.length - 1][0]).toUpperCase();
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Team crest. Pass `team` directly (e.g. admin preview) or a `teamId` resolved from the dataset in scope. */
export function Crest({ teamId, team, size = 48, className, title }: { teamId?: string; team?: Team; size?: number; className?: string; title?: string }) {
  const L = useMaybeLeague();
  const t = team ?? (teamId ? L?.team(teamId) : undefined);
  if (!t) return null;
  const id = `crest-${(t.id || "x").replace(/[^a-z0-9-]/gi, "")}-${size}`;
  const safe = (c: string, d: string) => (HEX.test(c) ? c : d);
  const primary = safe(t.colors.primary, "#334155"), secondary = safe(t.colors.secondary, "#1F2937"), accent = safe(t.colors.accent, "#805CFF");
  const emblem = emblemFor(t);
  const rim = contrast(accent, primary) > contrast(secondary, primary) ? accent : secondary;
  const lightBody = lum(primary) > 0.35;
  const ink = lightBody ? "#0B0F1C" : "#FFFFFF";
  return (
    <svg viewBox="0 0 100 116" width={size} height={size * 1.16} className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={primary} />
          <stop offset="1" stopColor={secondary} stopOpacity={lum(secondary) > 0.5 ? 0.35 : 1} />
        </linearGradient>
        <clipPath id={`${id}-c`}><path d="M50 4 92 16v38c0 28-18 46-42 58C26 100 8 82 8 54V16Z" /></clipPath>
      </defs>
      <path d="M50 4 92 16v38c0 28-18 46-42 58C26 100 8 82 8 54V16Z" fill={`url(#${id}-g)`} />
      <g clipPath={`url(#${id}-c)`}>
        <path d="M8 80 92 52v8L8 88Z" fill={accent} opacity={0.55} />
        <path d="M0 0h100v12H0Z" fill="#000" opacity={0.18} />
      </g>
      <path d="M50 4 92 16v38c0 28-18 46-42 58C26 100 8 82 8 54V16Z" fill="none" stroke={rim} strokeWidth={4} />
      <path d="M50 10 86 20v34c0 24-15 40-36 51C29 94 14 78 14 54V20Z" fill="none" stroke="#fff" strokeOpacity={0.18} strokeWidth={1.5} />
      {emblem ? (
        <g transform="translate(14 8) scale(0.72)"><path d={emblem} fill={ink} fillOpacity={0.92} stroke={ink} strokeOpacity={0.92} strokeWidth={t.id === "kites" ? 3 : 0} strokeLinecap="round" /></g>
      ) : (
        <text x="50" y="62" textAnchor="middle" fontFamily="var(--font-rajdhani), var(--font-jakarta), sans-serif" fontWeight={800} fontSize={34} letterSpacing={1} fill={ink} fillOpacity={0.92}>{monogram(t.name)}</text>
      )}
      <text x="50" y="92" textAnchor="middle" fontFamily="var(--font-rajdhani), var(--font-jakarta), sans-serif" fontWeight={800} fontSize={17} letterSpacing={1.5} fill={ink}>{t.short}</text>
    </svg>
  );
}

/** Crest + name, used in tables and lists. */
export function TeamTag({ teamId, size = 22, short = false, responsive = false, className, highlight }: { teamId: string; size?: number; short?: boolean; responsive?: boolean; className?: string; highlight?: boolean }) {
  const L = useMaybeLeague();
  const teamName = (x: string) => L?.teamName(x) ?? x;
  const teamShort = (x: string) => L?.teamShort(x) ?? x.slice(0, 3).toUpperCase();
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <Crest teamId={teamId} size={size} />
      {responsive ? (
        <span className={cn("truncate", highlight && "font-semibold text-fg")} title={teamName(teamId)}><span className="sm:hidden">{teamShort(teamId)}</span><span className="hidden sm:inline">{teamName(teamId)}</span></span>
      ) : <span className={cn("truncate", highlight && "font-semibold text-fg")} title={teamName(teamId)}>{short ? teamShort(teamId) : teamName(teamId)}</span>}
    </span>
  );
}
