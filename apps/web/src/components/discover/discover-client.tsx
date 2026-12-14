"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { api } from "@/lib/api";
import { useFavoriteSlugs } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { getClientMeta } from "@/games/registry";
import {
  buildShelves, hasAnswers, rankGames, whyLine,
  type Answers, type DiscoveryData, type ScoredInput,
} from "@/lib/discovery";
import { useDeviceGuess, useDiscoveryAnswers } from "@/lib/discovery-store";
import { GameCard, GameCardSkeleton } from "@/components/games/game-card";
import { GameRail } from "@/components/games/game-rail";
import { useViewer } from "@/components/games/use-viewer";
import { Button, LinkButton } from "@/components/ui/button";
import { EmptyState, SectionHeader } from "@/components/ui/primitives";

interface PublicRoom { code: string; game: { slug: string; title: string }; players: number; seats: number }

type Opt<K extends keyof Answers> = { value: NonNullable<Answers[K]>; label: string };

const MOODS: Opt<"mood">[] = [
  { value: "relaxing", label: "Something calm" },
  { value: "challenge", label: "A real challenge" },
  { value: "competitive", label: "Beat other people" },
  { value: "quick", label: "Quick go" },
  { value: "new", label: "Something new to me" },
  { value: "friends", label: "Play with a friend" },
];
const TIMES: Opt<"time">[] = [
  { value: "short", label: "Under 5 min" },
  { value: "medium", label: "About 10 min" },
  { value: "long", label: "Longer" },
];
const SKILLS: Opt<"skill">[] = [
  { value: "beginner", label: "New to this" },
  { value: "experienced", label: "I know what I'm doing" },
];
const CONTROLS: Opt<"controls">[] = [
  { value: "keyboard", label: "Keyboard" },
  { value: "mouse", label: "Mouse" },
  { value: "touch", label: "Touch" },
];
const MODES: Opt<"mode">[] = [
  { value: "solo", label: "Solo" },
  { value: "multi", label: "Online" },
];
const DEVICES: Opt<"device">[] = [
  { value: "low", label: "Older or slow" },
  { value: "standard", label: "Average" },
  { value: "high", label: "Fast" },
];
const TIER_LABEL = { low: "low-end", standard: "standard", high: "powerful" } as const;

function ChipGroup<K extends keyof Answers>({ legend, name, options, answers, onChange, hint, className }: {
  legend: string; name: K; options: Opt<K>[]; answers: Answers; onChange: (a: Answers) => void; hint?: ReactNode; className?: string;
}) {
  const current = answers[name];
  return (
    <fieldset className={cn("min-w-0 border-t border-line pt-4", className)}>
      <legend className="float-left mb-2.5 w-full text-sm font-semibold text-fg">{legend}</legend>
      <div className="clear-left flex flex-wrap gap-2">
        {options.map((o) => {
          const on = current === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ ...answers, [name]: on ? undefined : o.value })}
              className={cn(
                "inline-flex min-h-10 items-center rounded border px-3.5 text-sm font-medium transition-colors duration-150 pointer-coarse:min-h-11",
                on ? "border-accent bg-accent-soft text-fg" : "border-line-strong text-muted hover:border-[#4a4a4a] hover:bg-card-hover hover:text-fg",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}

export function DiscoverClient() {
  const [answers, setAnswers] = useDiscoveryAnswers();
  const device = useDeviceGuess();
  const [now] = useState(() => Date.now());
  const { me } = useViewer();

  const discovery = useQuery({ queryKey: ["discovery"], queryFn: () => api<DiscoveryData>("/games/discovery"), staleTime: 60_000 });
  const rooms = useQuery({ queryKey: ["mp-public-rooms"], queryFn: () => api<PublicRoom[]>("/multiplayer/rooms"), refetchInterval: 20_000, staleTime: 10_000 });
  const recent = useQuery({ queryKey: ["recent"], queryFn: () => api<{ slug: string }[]>("/me/recent"), enabled: !!me });
  const bests = useQuery({ queryKey: ["me-bests"], queryFn: () => api<{ game: { slug: string } }[]>("/me/bests"), enabled: !!me });
  const favs = useFavoriteSlugs(!!me);

  const games: ScoredInput[] = useMemo(
    () => (discovery.data?.games ?? []).map((g) => {
      const meta = getClientMeta(g.moduleKey);
      return { ...g, lightweight: !!meta?.fluid, hasHardMode: !!meta?.hasDifficulty };
    }),
    [discovery.data],
  );
  const openRooms = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of rooms.data ?? []) m[r.game.slug] = (m[r.game.slug] ?? 0) + 1;
    return m;
  }, [rooms.data]);
  const user = useMemo(() => {
    if (!me || !recent.data || !bests.data) return null;
    return { played: new Set([...recent.data.map((r) => r.slug), ...bests.data.map((b) => b.game.slug)]), favorites: favs.data ?? new Set<string>() };
  }, [me, recent.data, bests.data, favs.data]);

  const ranked = useMemo(
    () => (hasAnswers(answers) ? rankGames(games, answers, { now, openRooms, user, detectedDevice: device?.tier ?? null }) : []),
    [games, answers, now, openRooms, user, device],
  );
  const shelves = useMemo(() => buildShelves(games, openRooms), [games, openRooms]);
  const answered = hasAnswers(answers);
  const top = ranked.slice(0, 10);

  // Each game is shown once on the page: matches first, then each shelf keeps only games not shown yet.
  const shown = new Set(top.map((t) => t.game.slug));
  const fresh = (list: ScoredInput[], n = 5) => {
    const out = list.filter((g) => !shown.has(g.slug)).slice(0, n);
    for (const g of out) shown.add(g.slug);
    return out.length >= 3 ? out : [];
  };
  const roomGames = fresh(shelves.openRooms);
  const rails = [
    { title: "Done in five minutes", subtitle: "Measured from real sessions where we have five or more, otherwise games with short rounds.", games: fresh(shelves.quick) },
    { title: "About ten minutes", subtitle: "Puzzles, word and quiz games you can settle into.", games: fresh(shelves.tenMinute) },
    { title: "For a long evening", subtitle: "Strategy and board games.", games: fresh(shelves.long) },
    { title: "Easy to pick up", subtitle: "Easy by default.", games: fresh(shelves.beginner) },
    { title: "Hard on purpose", subtitle: "Games with a hard mode, or hard from the start.", games: fresh(shelves.challenging) },
    { title: "Fine on an old laptop", subtitle: "Page-based games that don't redraw a canvas all the time.", games: fresh(shelves.light) },
  ];
  const roomCount = (rooms.data ?? []).length;

  return (
    <>
      <section aria-labelledby="discover-q" className="mb-12 grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex items-start justify-between gap-3 lg:col-span-2">
          <div>
            <h2 id="discover-q" className="font-display text-[1.75rem] font-semibold leading-none">What do you feel like?</h2>
            <p className="mt-1.5 text-sm text-muted">Answer as many as you like. The list below updates as you tap, and your answers stay in this browser.</p>
          </div>
          {answered && <Button variant="ghost" size="sm" onClick={() => setAnswers({})}><RotateCcw size={14} aria-hidden /> Start over</Button>}
        </div>
        <ChipGroup className="lg:col-span-2" legend="Mood" name="mood" options={MOODS} answers={answers} onChange={setAnswers}
          hint={answers.mood === "new" && !me ? <><Link href="/login?next=/discover" className="font-medium text-fg underline underline-offset-4 hover:text-accent">Log in</Link> and we can skip the games you&apos;ve already played.</> : undefined} />
        <ChipGroup legend="Time" name="time" options={TIMES} answers={answers} onChange={setAnswers} />
        <ChipGroup legend="Experience" name="skill" options={SKILLS} answers={answers} onChange={setAnswers} />
        <ChipGroup legend="Controls" name="controls" options={CONTROLS} answers={answers} onChange={setAnswers}
          hint={device?.touchPrimary ? "Your screen says touch is its main input." : undefined} />
        <ChipGroup legend="Solo or online" name="mode" options={MODES} answers={answers} onChange={setAnswers} />
        <ChipGroup className="lg:col-span-2" legend="Your device" name="device" options={DEVICES} answers={answers} onChange={setAnswers}
          hint={device ? (
            <>
              {answers.device ? "Using your choice. " : <>Our guess: <b className="font-medium text-fg">{TIER_LABEL[device.tier]}</b>{device.confident ? "" : " (not sure)"}. Pick one to override it. </>}
              Based on {device.notes.join(", ")}. Browsers round these numbers, so it&apos;s only a hint.
            </>
          ) : "Checking your device…"} />
      </section>

      <section aria-labelledby="matches" className="mb-12">
        <SectionHeader id="matches" title="Your matches" count={answered && discovery.data ? ranked.length : undefined}
          subtitle={answered ? (discovery.data ? `${ranked.length} of ${games.length} games fit. Best fits first, top ten shown.` : undefined) : "Pick at least one answer above and we'll rank the whole catalogue."} />
        {discovery.isError ? (
          <EmptyState mascot="oops" title="We can't load the catalogue" description="The game server didn't answer. Try again in a moment." action={<Button variant="secondary" onClick={() => discovery.refetch()}>Try again</Button>} />
        ) : !discovery.data ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <GameCardSkeleton key={i} />)}</div>
        ) : !answered ? (
          <p className="border-t border-line py-5 text-sm text-muted">Nothing picked yet. The shelves further down work without any answers.</p>
        ) : top.length === 0 ? (
          <EmptyState mascot="lost" title="Nothing fits all of that" description={answers.mood === "friends" || answers.mode === "multi" ? "Only some games play online. Try dropping the controls or device answer." : "Controls and solo/online are strict filters. Try removing one of them."} action={<Button variant="secondary" onClick={() => setAnswers({})}>Start over</Button>} />
        ) : (
          <ol className="grid grid-cols-2 gap-x-3 gap-y-7 sm:gap-x-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {top.map((s, i) => {
              const why = whyLine(s);
              return (
                <li key={s.game.slug} className="flex min-w-0 flex-col gap-1.5">
                  <GameCard game={s.game} />
                  <p className="text-xs leading-snug text-muted">
                    <span className="sr-only">Match {i + 1}. </span>
                    {why ? <><span className="font-semibold text-fg">Why: </span>{why}</> : "Fits your answers"}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {discovery.data && (
        <>
          <section aria-labelledby="open-rooms" className="mb-12">
            {roomGames.length > 0 ? (
              <GameRail id="open-rooms" title="Rooms open right now" subtitle={`${roomCount} public ${roomCount === 1 ? "room is" : "rooms are"} waiting for a second player.`} games={roomGames} href="/multiplayer" linkLabel="Lobby" />
            ) : (
              <>
                <SectionHeader id="open-rooms" title="Rooms open right now" subtitle="Public rooms waiting for a player. Checked every 20 seconds." />
                <div className="flex flex-col items-start gap-3 border-t border-line py-5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted">{rooms.isError ? "We couldn't check the lobby just now." : rooms.data ? "No public rooms are open. Start one and send a friend the code, or try quick match." : "Checking the lobby…"}</p>
                  <LinkButton href="/multiplayer" variant="secondary" size="sm">Go to the lobby</LinkButton>
                </div>
              </>
            )}
          </section>

          {rails.map((r) => <GameRail key={r.title} title={r.title} subtitle={r.subtitle} games={r.games} />)}

          <p className="max-w-3xl border-t border-line pt-5 text-xs text-muted">
            How this works: games are ranked with plain rules over their categories, difficulty, controls, play counts and ratings, session lengths
            (only once a game has {discovery.data.minSessionSamples} or more finished plays) and, if you&apos;re logged in, what you&apos;ve already played.
            No AI service is involved and your answers don&apos;t leave this browser.
          </p>
        </>
      )}
    </>
  );
}
