import Link from "next/link";
import { CalendarClock, Crown, Swords, Users } from "lucide-react";
import { FORMAT_LABEL, type TournamentListItem } from "@/lib/tournaments";
import { Badge, ProgressBar } from "@/components/ui/primitives";
import { LocalTime } from "./local-time";
import { StatusBadge } from "./status-badge";

export function TournamentCard({ t }: { t: TournamentListItem }) {
  const accent = t.game.accentColor || "#805CFF";
  return (
    <article
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-card/80 transition-all duration-300 hover:-translate-y-1 hover:border-white/15 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      style={{ boxShadow: `inset 0 1px 0 0 ${accent}33` }}
    >
      <Link href={`/tournaments/${t.slug}`} className="absolute inset-0 z-[1] rounded-2xl" aria-label={`${t.title} – details`} />
      <div className="relative h-28 overflow-hidden" style={{ backgroundColor: `${accent}22` }}>
        {t.game.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.game.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover opacity-60 transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-card via-card/40 to-transparent" />
        <div className="absolute left-3 top-3 flex gap-1.5"><StatusBadge status={t.status} registrationOpen={t.registrationOpen} full={t.participantCount >= t.maxParticipants} /></div>
        <p className="absolute bottom-2 left-4 text-xs font-semibold uppercase tracking-widest" style={{ color: accent }}>{t.game.title}</p>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4 pt-2">
        <h3 className="font-display text-lg font-bold leading-snug">{t.title}</h3>
        <div className="flex flex-wrap gap-1.5"><Badge><Swords size={12} /> {FORMAT_LABEL[t.format]}</Badge></div>
        <div className="mt-auto space-y-2 text-sm">
          <div className="flex items-center justify-between text-muted">
            <span className="inline-flex items-center gap-1.5"><Users size={14} /> Players</span>
            <span className="tabular-nums text-fg">{t.participantCount}<span className="text-muted">/{t.maxParticipants}</span></span>
          </div>
          <ProgressBar value={t.participantCount / Math.max(1, t.maxParticipants)} className="h-1.5" />
          {t.status === "COMPLETED" && t.winner ? (
            <p className="flex items-center gap-1.5 text-warning"><Crown size={14} /> Won by <span className="font-semibold">{t.winner.displayName}</span></p>
          ) : (
            <p className="flex items-center gap-1.5 text-muted"><CalendarClock size={14} /> {t.status === "IN_PROGRESS" ? "Started" : "Scheduled"} <LocalTime iso={t.startsAt} className="text-fg/90" /></p>
          )}
        </div>
      </div>
    </article>
  );
}
