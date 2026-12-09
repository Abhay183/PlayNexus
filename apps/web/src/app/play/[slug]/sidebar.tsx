import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Crown, Gamepad2, Keyboard, Star, Trophy, Users } from "lucide-react";
import { cn, formatNumber } from "@/lib/format";
import type { GameCard, GameDetail, Leaderboard } from "@/lib/types";
import { Avatar } from "@/components/ui/primitives";
import { KeyList } from "@/components/ui/kbd";

const panel = "rounded-2xl border border-white/[0.07] bg-[#0e1325]/80 p-4";
const MEDAL = ["text-warning", "text-[#cfd6e6]", "text-[#d79a62]"];

export function PlaySidebar({ game, board, similar }: { game: GameDetail; board: Leaderboard | null; similar: GameCard[] }) {
  return (
    <aside className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <section className={panel}>
        <div className="flex gap-3">
          {game.thumbnailUrl && <Image src={game.thumbnailUrl} alt="" width={96} height={60} unoptimized className="h-[60px] w-24 shrink-0 rounded-lg object-cover ring-1 ring-white/10" />}
          <div className="min-w-0">
            <Link href={`/games/${game.slug}`} className="block truncate font-display font-semibold hover:text-violet-soft">{game.title}</Link>
            <p className="mt-0.5 flex items-center gap-2 text-xs text-muted">
              {game.rating !== null ? <span className="flex items-center gap-0.5 text-warning"><Star size={12} fill="currentColor" /> {game.rating.toFixed(1)}</span> : <span>Not rated yet</span>}
              <span>·</span><span>{formatNumber(game.stats.plays)} plays</span>
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {game.categories.slice(0, 3).map((c) => <Link key={c.slug} href={`/categories/${c.slug}`} className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-muted hover:text-fg">{c.name}</Link>)}
            </div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Mini icon={<Trophy size={13} />} label="Best" value={game.viewer?.personalBest != null ? formatNumber(game.viewer.personalBest) : "—"} className="text-warning" />
          <Mini icon={<Crown size={13} />} label="Record" value={game.stats.topScore ? formatNumber(game.stats.topScore.score) : "—"} />
          <Mini icon={<Users size={13} />} label="Players" value={formatNumber(game.stats.uniquePlayers)} />
        </div>
      </section>

      <section className={panel}>
        <header className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Trophy size={16} className="text-warning" /> Top players</h2>
          <Link href={`/games/${game.slug}#leaderboard`} className="flex items-center text-xs text-muted hover:text-fg">Full board <ChevronRight size={14} /></Link>
        </header>
        {board && board.items.length > 0 ? (
          <ol className="space-y-1">
            {board.items.slice(0, 5).map((e) => (
              <li key={e.userId}>
                <Link href={`/u/${e.username}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/5">
                  <span className={cn("w-5 text-center font-gaming text-base font-bold", MEDAL[e.rank - 1] ?? "text-muted")}>{e.rank}</span>
                  <Avatar src={e.avatarUrl} name={e.username} size={28} />
                  <span className="min-w-0 flex-1 truncate text-sm">{e.displayName}</span>
                  <span className="font-gaming text-base font-bold tabular-nums">{formatNumber(e.value)}</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : <p className="rounded-lg bg-white/[0.03] px-3 py-4 text-center text-sm text-muted">No scores yet – set the first record!</p>}
        <p className="mt-3 text-[11px] text-muted/70">Rankings refresh about every 30 seconds.</p>
      </section>

      {game.controls.length > 0 && (
        <section className={panel}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Keyboard size={16} className="text-cyan" /> Controls</h2>
          <dl className="space-y-2">
            {game.controls.map((c) => (
              <div key={c.action} className="flex items-start justify-between gap-3">
                <dt className="pt-0.5 text-xs text-muted">{c.action}</dt>
                <dd className="text-right"><KeyList keys={c.keys} /></dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {similar.length > 0 && (
        <section className={panel}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Gamepad2 size={16} className="text-violet-soft" /> Play next</h2>
          <ul className="space-y-1">
            {similar.slice(0, 4).map((g) => (
              <li key={g.id}>
                <Link href={`/play/${g.slug}`} className="group flex items-center gap-3 rounded-lg p-1.5 transition-colors hover:bg-white/5">
                  {g.thumbnailUrl && <Image src={g.thumbnailUrl} alt="" width={64} height={40} unoptimized className="h-10 w-16 shrink-0 rounded-md object-cover ring-1 ring-white/10 transition-transform group-hover:scale-105" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium group-hover:text-violet-soft">{g.title}</span>
                    <span className="block truncate text-xs text-muted">{g.category?.name}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

function Mini({ icon, label, value, className }: { icon: React.ReactNode; label: string; value: string; className?: string }) {
  return (
    <div className="rounded-xl bg-white/[0.04] px-2 py-2">
      <p className="flex items-center justify-center gap-1 whitespace-nowrap text-[10px] uppercase tracking-wide text-muted">{icon}{label}</p>
      <p className={cn("mt-0.5 font-gaming text-lg font-bold leading-none", className)}>{value}</p>
    </div>
  );
}
