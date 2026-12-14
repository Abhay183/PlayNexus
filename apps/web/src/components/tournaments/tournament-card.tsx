import Link from "next/link";
import { FORMAT_LABEL, type TournamentListItem } from "@/lib/tournaments";
import { LocalTime } from "./local-time";
import { StatusBadge } from "./status-badge";

/** One tournament as a row in a list: artwork, title, game and format, players, date or winner. */
export function TournamentCard({ t }: { t: TournamentListItem }) {
  return (
    <article className="group relative grid grid-cols-[88px_minmax(0,1fr)] items-center gap-x-4 gap-y-1 py-4 sm:grid-cols-[120px_minmax(0,1fr)_auto] sm:gap-x-6">
      <span className="row-span-2 block aspect-[16/10] overflow-hidden rounded border border-line sm:row-span-1" style={{ backgroundColor: `${t.game.accentColor}1f` }} aria-hidden>
        {t.game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.game.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        )}
      </span>
      <div className="min-w-0">
        <h3 className="truncate text-lg font-semibold leading-snug">
          <Link href={`/tournaments/${t.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent group-hover:text-accent">{t.title}</Link>
        </h3>
        <p className="truncate text-sm text-muted">{t.game.title} · {FORMAT_LABEL[t.format].toLowerCase()}</p>
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:col-start-3 sm:justify-end sm:text-right">
        <StatusBadge status={t.status} registrationOpen={t.registrationOpen} full={t.participantCount >= t.maxParticipants} />
        <span className="tabular-nums text-muted"><span className="text-fg">{t.participantCount}</span>/{t.maxParticipants} players</span>
        {t.status === "COMPLETED" && t.winner
          ? <span className="text-muted">Won by <span className="font-medium text-fg">{t.winner.displayName}</span></span>
          : <span className="text-muted">{t.status === "IN_PROGRESS" ? "Started" : "Starts"} <LocalTime iso={t.startsAt} className="text-fg" /></span>}
      </div>
    </article>
  );
}
