import { BadgeCheck, Gamepad2, ShieldCheck, Users, Zap } from "lucide-react";

/** Factual platform promises – every line here is true of the product today. */
export function ValueStrip({ totalGames }: { totalGames: number }) {
  const items = [
    { icon: Gamepad2, title: `${totalGames} original games`, sub: "Made in-house, no clones", tone: "#805CFF" },
    { icon: Zap, title: "Instant play", sub: "No downloads or installs", tone: "#00D4FF" },
    { icon: ShieldCheck, title: "Fair leaderboards", sub: "Scores verified on our server", tone: "#22C98A" },
    { icon: Users, title: "Live multiplayer", sub: "Play friends in real time", tone: "#FFB547" },
    { icon: BadgeCheck, title: "Free, no pay-to-win", sub: "Skill is the only upgrade", tone: "#FF4D6D" },
  ];
  return (
    <section aria-label="Why PlayNexus" className="mb-10 grid grid-cols-2 gap-2 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
      {items.map(({ icon: Icon, title, sub, tone }, k) => (
        <div key={title} className={`flex items-center gap-3 rounded-xl border border-white/[0.06] bg-card/60 px-3 py-3 ${k === 4 ? "col-span-2 sm:col-span-1" : ""}`}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg" style={{ background: `${tone}1f`, color: tone, boxShadow: `inset 0 0 0 1px ${tone}33` }}><Icon size={19} /></span>
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight sm:truncate">{title}</p>
            <p className="mt-0.5 text-xs leading-snug text-muted sm:truncate">{sub}</p>
          </div>
        </div>
      ))}
    </section>
  );
}
