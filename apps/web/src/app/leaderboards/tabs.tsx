"use client";
import { useState } from "react";
import { useMe } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { Select } from "@/components/ui/primitives";

export function LeaderboardTabs({ games }: { games: { slug: string; title: string }[] }) {
  const { data: me } = useMe();
  const [tab, setTab] = useState<"global" | "game" | "friends">("global");
  const [game, setGame] = useState(games[0]?.slug ?? "");
  const tabs = [["global", "Global XP"], ["game", "By game"], ...(me ? [["friends", "Friends"]] : [])] as [typeof tab, string][];
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl border border-line bg-card p-1" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={cn("rounded-lg px-4 py-2 text-sm font-semibold transition-colors", tab === k ? "bg-violet text-white" : "text-muted hover:text-fg")}>{label}</button>
          ))}
        </div>
        {tab === "game" && (
          <Select aria-label="Game" value={game} onChange={(e) => setGame(e.target.value)} className="w-56">
            {games.map((g) => <option key={g.slug} value={g.slug}>{g.title}</option>)}
          </Select>
        )}
      </div>
      {tab === "global" && <LeaderboardTable key="global" source="global" />}
      {tab === "game" && game && <LeaderboardTable key={game} source={game} />}
      {tab === "friends" && <LeaderboardTable key="friends" source="friends" />}
    </div>
  );
}
