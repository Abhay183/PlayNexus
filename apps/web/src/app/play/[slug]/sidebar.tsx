import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Star } from "lucide-react";
import { cn, formatNumber } from "@/lib/format";
import type { GameCard, GameDetail, Leaderboard } from "@/lib/types";
import { Avatar } from "@/components/ui/primitives";
import { KeyList } from "@/components/ui/kbd";
import { ControlsTable } from "@/components/games/game-guide";
import { guideFor } from "@/lib/game-guides";
import { PersonalBestValue } from "@/components/games/personal-best";

const panel = "rounded-md border border-line bg-card p-4";
const heading = "font-display text-xl font-semibold leading-tight";

export function PlaySidebar({ game, board, similar }: { game: GameDetail; board: Leaderboard | null; similar: GameCard[] }) {
  const guide = guideFor(game.slug);
  return (
    <aside className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <section className={panel}>
        <div className="flex gap-3">
          {game.thumbnailUrl && <Image src={game.thumbnailUrl} alt="" width={96} height={60} unoptimized className="h-[60px] w-24 shrink-0 rounded object-cover" />}
          <div className="min-w-0">
            <Link href={`/games/${game.slug}`} className="block truncate font-display text-xl font-semibold leading-tight hover:text-accent">{game.title}</Link>
            <p className="mt-0.5 flex items-center gap-2 text-xs text-muted">
              {game.rating !== null ? <span className="flex items-center gap-0.5 text-fg"><Star size={12} fill="currentColor" className="text-accent" aria-hidden /> {game.rating.toFixed(1)}</span> : <span>Not rated yet</span>}
              <span>·</span><span>{formatNumber(game.stats.plays)} plays</span>
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {game.categories.slice(0, 3).map((c) => <Link key={c.slug} href={`/categories/${c.slug}`} className="rounded border border-line px-2 py-0.5 text-xs text-muted transition-colors hover:border-line-strong hover:text-fg">{c.name}</Link>)}
            </div>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-3 divide-x divide-line border-t border-line pt-3">
          <Mini label="Your best" value={<PersonalBestValue slug={game.slug} />} className="text-accent" />
          <Mini label="Record" value={game.stats.topScore ? formatNumber(game.stats.topScore.score) : "–"} />
          <Mini label="Players" value={formatNumber(game.stats.uniquePlayers)} />
        </dl>
      </section>

      <section className={panel}>
        <header className="mb-1 flex items-center justify-between gap-2">
          <h2 className={heading}>Top players</h2>
          <Link href={`/games/${game.slug}#leaderboard`} className="flex min-h-11 items-center text-sm text-muted hover:text-fg">Full leaderboard <ChevronRight size={16} strokeWidth={1.75} /></Link>
        </header>
        {board && board.items.length > 0 ? (
          <ol className="divide-y divide-line">
            {board.items.slice(0, 5).map((e) => (
              <li key={e.userId}>
                <Link href={`/u/${e.username}`} className="flex min-h-11 items-center gap-3 py-1.5 transition-colors hover:text-accent">
                  <span className={cn("w-5 text-center font-display text-lg font-bold tabular-nums", e.rank === 1 ? "text-accent" : "text-muted")}>{e.rank}</span>
                  <Avatar src={e.avatarUrl} name={e.username} size={28} />
                  <span className="min-w-0 flex-1 truncate text-sm">{e.displayName}</span>
                  <span className="font-display text-lg font-semibold tabular-nums">{formatNumber(e.value)}</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : <p className="py-4 text-sm text-muted">No scores yet. The first finished run sets the record.</p>}
        <p className="mt-2 text-xs text-subtle">Updates about every 30 seconds.</p>
      </section>

      {(guide?.controls.length || game.controls.length > 0) && (
        <section className={panel}>
          <h2 className={cn(heading, "mb-3")}>Controls</h2>
          {guide ? <ControlsTable controls={guide.controls} compact /> : (
            <dl className="space-y-2">
              {game.controls.map((c) => (
                <div key={c.action} className="flex items-start justify-between gap-3">
                  <dt className="pt-0.5 text-xs text-muted">{c.action}</dt>
                  <dd className="text-right"><KeyList keys={c.keys} /></dd>
                </div>
              ))}
            </dl>
          )}
          <Link href={`/games/${game.slug}#how-to-play`} className="mt-3 inline-flex min-h-10 items-center gap-1 text-sm font-medium text-muted transition-colors hover:text-fg">Full guide and scoring <ChevronRight className="h-4 w-4" aria-hidden /></Link>
        </section>
      )}

      {similar.length > 0 && (
        <section className={panel}>
          <h2 className={cn(heading, "mb-2")}>Play next</h2>
          <ul className="divide-y divide-line">
            {similar.slice(0, 4).map((g) => (
              <li key={g.id}>
                <Link href={`/play/${g.slug}`} className="group flex items-center gap-3 py-2">
                  {g.thumbnailUrl && <Image src={g.thumbnailUrl} alt="" width={64} height={40} unoptimized className="h-10 w-16 shrink-0 rounded object-cover" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium transition-colors group-hover:text-accent">{g.title}</span>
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

function Mini({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className="min-w-0 px-3 first:pl-0">
      <dt className="whitespace-nowrap text-xs text-muted">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-display text-2xl font-bold leading-none tabular-nums", className)}>{value}</dd>
    </div>
  );
}
