"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BatteryLow, Brain, Clock, Coffee, Cpu, Flame, Gamepad2, Hourglass, Keyboard, Monitor, MousePointer2, RotateCcw,
  Smartphone, Sparkles, Sprout, Swords, Timer, Trophy, User, Users, Wand2, Zap,
} from "lucide-react";
import { api } from "@/lib/api";
import { useFavoriteSlugs, useMe } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { getClientMeta } from "@/games/registry";
import {
  buildShelves, hasAnswers, rankGames, whyLine,
  type Answers, type DiscoveryData, type ScoredInput,
} from "@/lib/discovery";
import { useDeviceGuess, useDiscoveryAnswers } from "@/lib/discovery-store";
import { GameCard, GameCardSkeleton } from "@/components/games/game-card";
import { GameRail } from "@/components/games/game-rail";
import { Button, LinkButton } from "@/components/ui/button";
import { EmptyState, SectionHeader } from "@/components/ui/primitives";

interface PublicRoom { code: string; game: { slug: string; title: string }; players: number; seats: number }

type Opt<K extends keyof Answers> = { value: NonNullable<Answers[K]>; label: string; icon: ReactNode };

const MOODS: Opt<"mood">[] = [
  { value: "relaxing", label: "Relaxing", icon: <Coffee size={16} /> },
  { value: "challenge", label: "Exciting challenge", icon: <Flame size={16} /> },
  { value: "competitive", label: "Competitive", icon: <Trophy size={16} /> },
  { value: "quick", label: "Quick game", icon: <Zap size={16} /> },
  { value: "new", label: "Something new", icon: <Sparkles size={16} /> },
  { value: "friends", label: "Play with friends", icon: <Users size={16} /> },
];
const TIMES: Opt<"time">[] = [
  { value: "short", label: "Under 5 min", icon: <Timer size={16} /> },
  { value: "medium", label: "About 10 min", icon: <Clock size={16} /> },
  { value: "long", label: "Long session", icon: <Hourglass size={16} /> },
];
const SKILLS: Opt<"skill">[] = [
  { value: "beginner", label: "Beginner", icon: <Sprout size={16} /> },
  { value: "experienced", label: "Experienced", icon: <Swords size={16} /> },
];
const CONTROLS: Opt<"controls">[] = [
  { value: "keyboard", label: "Keyboard", icon: <Keyboard size={16} /> },
  { value: "mouse", label: "Mouse", icon: <MousePointer2 size={16} /> },
  { value: "touch", label: "Touch", icon: <Smartphone size={16} /> },
];
const MODES: Opt<"mode">[] = [
  { value: "solo", label: "Solo", icon: <User size={16} /> },
  { value: "multi", label: "Multiplayer", icon: <Users size={16} /> },
];
const DEVICES: Opt<"device">[] = [
  { value: "low", label: "Low-end / older", icon: <BatteryLow size={16} /> },
  { value: "standard", label: "Standard", icon: <Monitor size={16} /> },
  { value: "high", label: "Powerful", icon: <Cpu size={16} /> },
];
const TIER_LABEL = { low: "low-end", standard: "standard", high: "powerful" } as const;

function ChipGroup<K extends keyof Answers>({ legend, name, options, answers, onChange, hint }: {
  legend: string; name: K; options: Opt<K>[]; answers: Answers; onChange: (a: Answers) => void; hint?: ReactNode;
}) {
  const current = answers[name];
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold text-fg/90">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = current === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ ...answers, [name]: on ? undefined : o.value })}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet",
                on ? "border-violet bg-violet/20 text-fg shadow-[0_0_0_1px_rgb(128_92_255/0.5)]" : "border-line bg-bg-2/70 text-muted hover:border-violet/50 hover:text-fg",
              )}
            >
              <span className={on ? "text-violet-soft" : ""} aria-hidden>{o.icon}</span>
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
  const { data: me } = useMe();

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

  return (
    <>
      {/* WIZARD */}
      <section aria-labelledby="discover-q" className="relative mb-12 overflow-hidden rounded-3xl border border-white/[0.08] p-5 sm:p-8"
        style={{ background: "radial-gradient(70% 120% at 100% 0%, #805CFF2e, transparent 60%), radial-gradient(60% 100% at 0% 100%, #00D4FF1a, transparent 60%), #10142a" }}>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="discover-q" className="flex items-center gap-2 font-display text-xl font-bold sm:text-2xl"><Wand2 size={20} className="text-violet-soft" aria-hidden /> What are you in the mood for?</h2>
            <p className="mt-1 text-sm text-muted">Every question is optional – results update as you tap. Your picks are saved on this device.</p>
          </div>
          {answered && <Button variant="ghost" size="sm" onClick={() => setAnswers({})}><RotateCcw size={14} /> Clear answers</Button>}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="lg:col-span-2"><ChipGroup legend="1 · Mood" name="mood" options={MOODS} answers={answers} onChange={setAnswers}
            hint={answers.mood === "new" && !me ? <><Link href="/login?next=/discover" className="text-violet-soft hover:text-fg">Log in</Link> to prioritise games you haven&apos;t played yet.</> : undefined} /></div>
          <ChipGroup legend="2 · Time available" name="time" options={TIMES} answers={answers} onChange={setAnswers} />
          <ChipGroup legend="3 · Skill level" name="skill" options={SKILLS} answers={answers} onChange={setAnswers} />
          <ChipGroup legend="4 · Controls" name="controls" options={CONTROLS} answers={answers} onChange={setAnswers}
            hint={device?.touchPrimary ? "Your screen reports touch as the main input." : undefined} />
          <ChipGroup legend="5 · Solo or multiplayer" name="mode" options={MODES} answers={answers} onChange={setAnswers} />
          <div className="lg:col-span-2">
            <ChipGroup legend="6 · Your device" name="device" options={DEVICES} answers={answers} onChange={setAnswers}
              hint={device ? (
                <>
                  {answers.device ? "Using your choice. " : <>Auto-detected as <b className="text-fg">{TIER_LABEL[device.tier]}</b>{device.confident ? "" : " (low confidence)"} – pick one to override. </>}
                  We read: {device.notes.join(", ")}. Browsers round or hide these values, so this is only a hint.
                </>
              ) : "Detecting…"} />
          </div>
        </div>
      </section>

      {/* MATCHES */}
      <section aria-label="Your matches" className="mb-12">
        <SectionHeader title="Your Matches" subtitle={answered ? (discovery.data ? `${ranked.length} of ${games.length} games fit your answers · best matches first` : undefined) : "Answer any question above and we'll rank every game for you."} icon={<Sparkles size={20} />} />
        {discovery.isError ? (
          <EmptyState mascot="oops" title="We couldn't load the game catalogue" description="Please try again in a moment." action={<Button onClick={() => discovery.refetch()}>Retry</Button>} />
        ) : !discovery.data ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <GameCardSkeleton key={i} />)}</div>
        ) : !answered ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-bg-2/40 px-5 py-8 text-center text-sm text-muted">
            <Gamepad2 className="mx-auto mb-2 text-violet-soft" aria-hidden />
            Tap a mood, a time or anything else above – or browse the ready-made shelves below.
          </div>
        ) : top.length === 0 ? (
          <EmptyState mascot="lost" title="No game fits all of those answers" description={answers.mood === "friends" || answers.mode === "multi" ? "Only some games support online play. Try removing a control or device answer." : "Try removing one of your answers – controls and solo/multiplayer act as strict filters."} action={<Button onClick={() => setAnswers({})}>Clear answers</Button>} />
        ) : (
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            {top.map((s, i) => {
              const why = whyLine(s);
              return (
                <li key={s.game.slug} className="flex flex-col gap-2">
                  <GameCard game={s.game} />
                  <p className="px-1 text-xs leading-snug text-muted">
                    <span className="sr-only">Match {i + 1}. </span>
                    {why ? <><span className="font-semibold text-cyan">Why: </span>{why}</> : "Fits your filters"}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* PRESET SHELVES */}
      {discovery.data && (
        <>
          <GameRail title="Quick Games" subtitle="Under 5 minutes · real median session time where we have 5+ plays, otherwise short-round genres" icon={<Zap size={20} />} games={shelves.quick} />
          <GameRail title="10-Minute Sessions" subtitle="Puzzle, word and knowledge games you can settle into" icon={<Clock size={20} />} games={shelves.tenMinute} />
          <GameRail title="Long Sessions" subtitle="Strategy and board games for when you have time" icon={<Hourglass size={20} />} games={shelves.long} />
          <GameRail title="Beginner-Friendly" subtitle="Easy default difficulty" icon={<Sprout size={20} />} games={shelves.beginner} />
          <GameRail title="Challenging" subtitle="Skill-testing games with a Hard mode" icon={<Flame size={20} />} games={shelves.challenging} />
          <GameRail title="Light on Low-End Devices" subtitle="Simple page-based games without a constantly redrawn canvas" icon={<BatteryLow size={20} />} games={shelves.light} />

          <section aria-label="Multiplayer with open rooms" className="mb-12">
            {shelves.openRooms.length > 0 ? (
              <GameRail title="Multiplayer – Rooms Open Now" subtitle={`${(rooms.data ?? []).length} public room${(rooms.data ?? []).length === 1 ? "" : "s"} waiting for a player right now`} icon={<Users size={20} />} games={shelves.openRooms} href="/multiplayer" />
            ) : (
              <>
                <SectionHeader title="Multiplayer – Rooms Open Now" subtitle="Live public rooms, refreshed every 20 seconds" icon={<Users size={20} />} />
                <div className="flex flex-col items-start gap-3 rounded-2xl border border-white/[0.08] bg-bg-2/50 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted">{rooms.isError ? "We couldn't check the lobby right now." : rooms.data ? "No public rooms are open right now. Start one and invite a friend – or use quick match." : "Checking the lobby…"}</p>
                  <LinkButton href="/multiplayer" size="sm"><Users size={15} /> Create a room</LinkButton>
                </div>
              </>
            )}
          </section>

          <p className="mb-4 flex items-start gap-2 text-xs text-muted">
            <Brain size={14} className="mt-0.5 shrink-0" aria-hidden />
            How this works: games are ranked by simple, transparent rules using each game&apos;s categories, difficulty, controls, real play counts and ratings, real session lengths (only with {discovery.data.minSessionSamples}+ completed plays) and – if you&apos;re logged in – your own history. No AI services involved, and your answers stay in this browser.
          </p>
        </>
      )}
    </>
  );
}
