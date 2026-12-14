"use client";
import { useState } from "react";
import { LeaderboardTable } from "@/components/leaderboard-table";
import { Field, Select } from "@/components/ui/primitives";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useViewer } from "@/components/games/use-viewer";

type Tab = "global" | "game" | "friends";

export function LeaderboardTabs({ games }: { games: { slug: string; title: string }[] }) {
  // useViewer (not useMe) so the Friends tab only appears after hydration and the first render matches the server.
  const { me } = useViewer();
  const [tab, setTab] = useState<Tab>("global");
  const [game, setGame] = useState(games[0]?.slug ?? "");
  const items: { value: Tab; label: string }[] = [
    { value: "global", label: "Everyone, by XP" },
    { value: "game", label: "Best scores by game" },
    ...(me ? [{ value: "friends" as const, label: "Friends" }] : []),
  ];
  const active: Tab = tab === "friends" && !me ? "global" : tab;
  return (
    <div>
      <Tabs id="lb" items={items} value={active} onChange={setTab} label="Leaderboard" className="mb-6" />
      <TabPanel tabsId="lb" value={active}>
        {active === "global" && (
          <>
            <p className="mb-4 max-w-2xl text-sm text-muted">XP comes from playing, daily challenges and achievements. One table for the whole site.</p>
            <LeaderboardTable key="global" source="global" />
          </>
        )}
        {active === "game" && (
          games.length === 0 ? <p className="text-sm text-muted">No single-player games to rank yet.</p> : (
            <>
              <div className="mb-5 max-w-xs"><Field label="Game" htmlFor="lb-game"><Select id="lb-game" value={game} onChange={(e) => setGame(e.target.value)} className="w-full">
                {games.map((g) => <option key={g.slug} value={g.slug}>{g.title}</option>)}
              </Select></Field></div>
              {game && <LeaderboardTable key={game} source={game} />}
            </>
          )
        )}
        {active === "friends" && (
          <>
            <p className="mb-4 text-sm text-muted">You and the people you&apos;ve added as friends, by total XP.</p>
            <LeaderboardTable key="friends" source="friends" />
          </>
        )}
      </TabPanel>
    </div>
  );
}
