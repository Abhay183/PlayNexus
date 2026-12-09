"use client";
import { useState } from "react";
import { Coins } from "lucide-react";
import type { TossState } from "@/league/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { Crest } from "../team";
import { useLeague } from "../league-data";

function Coin({ face, spinning }: { face: "heads" | "tails" | null; spinning: boolean }) {
  return (
    <div className={cn("relative mx-auto grid h-24 w-24 place-items-center rounded-full border-4 border-warning/70 bg-[radial-gradient(circle_at_35%_30%,#FFE6A8,#D99A1E_60%,#8A5A08)] font-gaming text-2xl font-extrabold text-[#5A3A00] shadow-[0_10px_40px_-10px_rgb(255_181_71/0.6)]", spinning && "npl-coin-spin")} aria-hidden>
      {face ? (face === "heads" ? "H" : "T") : "?"}
      <style>{`.npl-coin-spin{animation:npl-coin .5s linear infinite}@keyframes npl-coin{0%{transform:rotateY(0)}100%{transform:rotateY(360deg)}}`}</style>
    </div>
  );
}

function TeamBadge({ id }: { id: string }) {
  const L = useLeague();
  return (
    <div className="flex flex-col items-center gap-2">
      <Crest teamId={id} size={64} title={L.teamName(id)} />
      <span className="font-display text-sm font-bold leading-tight sm:text-base">{L.teamName(id)}</span>
    </div>
  );
}

/** The user calls the toss. */
export function TossCallPanel({ home, away, busy, onCall }: { home: string; away: string; busy: boolean; onCall: (c: "heads" | "tails") => void }) {
  const [called, setCalled] = useState<"heads" | "tails" | null>(null);
  return (
    <div className="mx-auto max-w-lg space-y-5 text-center">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
        <TeamBadge id={home} />
        <span className="grid h-10 w-10 place-items-center rounded-full border border-line bg-bg/70 font-gaming text-sm font-bold text-muted">VS</span>
        <TeamBadge id={away} />
      </div>
      <Coin face={null} spinning={busy} />
      <div>
        <h2 className="font-display text-2xl font-bold">Call the toss</h2>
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
export function TossResultPanel({ toss, userTeam, mustDecide, busy, onDecide, onContinue }: {
  toss: TossState; userTeam: string; mustDecide: boolean; busy: boolean; onDecide: (c: "bat" | "bowl") => void; onContinue?: () => void;
}) {
  const L = useLeague();
  const userWon = toss.winner === userTeam;
  return (
    <div className="mx-auto max-w-lg space-y-5 text-center" role="status" aria-live="polite">
      <Coin face={toss.coin} spinning={false} />
      <div>
        <p className="text-sm text-muted">You called <b className="capitalize text-fg">{toss.call}</b> – it&apos;s <b className="capitalize text-fg">{toss.coin}</b>.</p>
        <h2 className="mt-1 font-display text-2xl font-bold">{userWon ? "You won the toss!" : `${L.teamName(toss.winner)} won the toss`}</h2>
        {!mustDecide && <p className="mt-1 text-sm text-muted">{userWon ? "You" : "They"} chose to <b className="text-fg">{toss.decision}</b> first.</p>}
      </div>
      {mustDecide ? (
        <div className="flex justify-center gap-3">
          <Button size="lg" onClick={() => onDecide("bat")} loading={busy} disabled={busy} className="min-w-32">Bat first</Button>
          <Button size="lg" variant="secondary" onClick={() => onDecide("bowl")} disabled={busy} className="min-w-32">Bowl first</Button>
        </div>
      ) : onContinue ? (
        <Button size="lg" onClick={onContinue}>Pick your XI</Button>
      ) : null}
    </div>
  );
}
