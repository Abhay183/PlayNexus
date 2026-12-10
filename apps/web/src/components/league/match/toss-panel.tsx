"use client";
import { useState } from "react";
import { Coins } from "lucide-react";
import type { TossState } from "@/league/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { Crest } from "../team";
import { useLeague } from "../league-data";

function Coin({ face, spinning, small }: { face: "heads" | "tails" | null; spinning: boolean; small?: boolean }) {
  return (
    <div className={cn("relative mx-auto grid", small ? "h-14 w-14 text-xl" : "h-24 w-24 text-2xl", "place-items-center rounded-full border-4 border-warning/70 bg-[radial-gradient(circle_at_35%_30%,#FFE6A8,#D99A1E_60%,#8A5A08)] font-gaming font-extrabold text-[#5A3A00] shadow-[0_10px_40px_-10px_rgb(255_181_71/0.6)]", spinning && "npl-coin-spin")} aria-hidden>
      {face ? (face === "heads" ? "H" : "T") : "?"}
      <style>{`.npl-coin-spin{animation:npl-coin .5s linear infinite}@keyframes npl-coin{0%{transform:rotateY(0)}100%{transform:rotateY(360deg)}}`}</style>
    </div>
  );
}

function TeamBadge({ id, small }: { id: string; small?: boolean }) {
  const L = useLeague();
  return (
    <div className="flex min-w-0 flex-col items-center gap-2">
      <Crest teamId={id} size={small ? 40 : 64} title={L.teamName(id)} />
      <span className="font-display text-sm font-bold leading-tight [overflow-wrap:anywhere] sm:text-base">{L.teamName(id)}</span>
    </div>
  );
}

/** The user calls the toss. */
/** `compact`: the glass card over the 3D stadium (smaller crests and coin). */
export function TossCallPanel({ home, away, busy, onCall, compact }: { home: string; away: string; busy: boolean; onCall: (c: "heads" | "tails") => void; compact?: boolean }) {
  const [called, setCalled] = useState<"heads" | "tails" | null>(null);
  return (
    <div className={cn("mx-auto max-w-lg text-center", compact ? "space-y-3 sm:space-y-4 [@media(max-height:520px)]:space-y-2" : "space-y-5")}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
        <TeamBadge id={home} small={compact} />
        <span className="grid h-10 w-10 place-items-center rounded-full border border-line bg-bg/70 font-gaming text-sm font-bold text-muted">VS</span>
        <TeamBadge id={away} small={compact} />
      </div>
      <div className={cn(compact && "[@media(max-height:520px)]:hidden")}><Coin face={null} spinning={busy} small={compact} /></div>
      <div>
        <h2 className={cn("font-display font-bold", compact ? "text-xl sm:text-2xl" : "text-2xl")}>Call the toss</h2>
        <p className="mt-1 text-sm text-muted">{busy ? "Flipping the coin…" : "The coin is flipped on the server – call it."}</p>
      </div>
      <div className="flex justify-center gap-3">
        {(["heads", "tails"] as const).map((c) => (
          <Button key={c} size="lg" variant={called === c ? "primary" : "secondary"} loading={busy && called === c} disabled={busy} onClick={() => { setCalled(c); onCall(c); }} className="min-w-32 capitalize">
            <Coins className="h-4 w-4" /> {c}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Shows the toss outcome; if the user won, asks bat or bowl. */
export function TossResultPanel({ toss, userTeam, mustDecide, busy, onDecide, onContinue, compact }: {
  toss: TossState; userTeam: string; mustDecide: boolean; busy: boolean; onDecide: (c: "bat" | "bowl") => void; onContinue?: () => void; compact?: boolean;
}) {
  const L = useLeague();
  const userWon = toss.winner === userTeam;
  const [choice, setChoice] = useState<"bat" | "bowl" | null>(null);
  return (
    <div className={cn("mx-auto max-w-lg text-center", compact ? "space-y-3 sm:space-y-4" : "space-y-5")} role="status" aria-live="polite">
      <div className={cn(compact && "[@media(max-height:520px)]:hidden")}><Coin face={toss.coin} spinning={false} small={compact} /></div>
      <div>
        <p className="text-sm text-muted">You called <b className="capitalize text-fg">{toss.call}</b> – it&apos;s <b className="capitalize text-fg">{toss.coin}</b>.</p>
        <h2 className="mt-1 font-display text-2xl font-bold">{userWon ? "You won the toss!" : `${L.teamName(toss.winner)} won the toss`}</h2>
        {!mustDecide && <p className="mt-1 text-sm text-muted">{userWon ? "You" : "They"} chose to <b className="text-fg">{toss.decision}</b> first.</p>}
      </div>
      {mustDecide ? (
        <div className="flex justify-center gap-3">
          <Button size="lg" variant={choice === "bowl" ? "secondary" : "primary"} onClick={() => { setChoice("bat"); onDecide("bat"); }} loading={busy && choice === "bat"} disabled={busy} className="min-w-32">Bat first</Button>
          <Button size="lg" variant={choice === "bowl" ? "primary" : "secondary"} onClick={() => { setChoice("bowl"); onDecide("bowl"); }} loading={busy && choice === "bowl"} disabled={busy} className="min-w-32">Bowl first</Button>
        </div>
      ) : onContinue ? (
        <Button size="lg" onClick={onContinue}>Pick your XI</Button>
      ) : null}
    </div>
  );
}
