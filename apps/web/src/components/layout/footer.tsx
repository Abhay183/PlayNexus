import Link from "next/link";
import { Compass, Gamepad2, ShieldCheck, Sparkles, Trophy } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { Mascot } from "@/components/ui/mascot";
import { FooterCtaGate } from "./footer-cta";

const COLS = [
  { title: "Play", links: [["Explore games", "/games"], ["Nexus Worlds", "/worlds"], ["Find a game for me", "/discover"], ["Trending", "/trending"], ["New games", "/new"], ["Categories", "/categories"], ["Multiplayer", "/multiplayer"]] },
  { title: "Compete", links: [["Nexus Premier League", "/league"], ["IPL history (real data)", "/cricket-history"], ["Tournaments", "/tournaments"], ["Leaderboards", "/leaderboards"], ["Achievements", "/achievements"], ["Daily challenges", "/#daily-challenges"]] },
  { title: "PlayNexus", links: [["About us", "/about"], ["Comfort & performance", "/preferences"], ["Help center", "/help"], ["Contact", "/contact"]] },
  { title: "Legal", links: [["Privacy policy", "/privacy"], ["Terms & conditions", "/terms"]] },
] as const;

export function Footer() {
  return (
    <footer className="relative mt-20 pb-24 lg:pb-0">
      {/* Call to action band (hidden where it would be noise) */}
      <FooterCtaGate>
      <div className="mx-auto mb-14 max-w-[1400px] px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl border border-white/10 px-6 py-10 sm:px-12"
          style={{ background: "radial-gradient(60% 140% at 0% 0%, #805CFF55, transparent 60%), radial-gradient(60% 140% at 100% 100%, #00D4FF40, transparent 60%), #121830" }}>
          <div className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 rounded-full bg-cyan/20 blur-3xl" aria-hidden />
          <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="flex items-center gap-5">
            <Mascot pose="cheer" size={104} className="hidden shrink-0 sm:block" />
            <div>
              <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-cyan"><Sparkles size={14} /> Ready, player one?</p>
              <h2 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Jump into a game in seconds.</h2>
              <p className="mt-1 text-sm text-fg/70">Free, instant, and every score on the board is verified.</p>
            </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/games" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 font-semibold text-bg transition-transform hover:-translate-y-0.5"><Gamepad2 size={18} /> Browse games</Link>
              <Link href="/leaderboards" className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 font-semibold backdrop-blur hover:bg-white/10"><Trophy size={18} /> Leaderboards</Link>
            </div>
          </div>
        </div>
      </div>
      </FooterCtaGate>

      <div className="border-t border-line bg-bg-2/40">
        <div className="mx-auto grid max-w-[1400px] gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-sm text-muted">Play More. Compete Harder. Become Legendary. Free browser games – no downloads, no pay-to-win.</p>
            <ul className="mt-5 space-y-2 text-xs text-muted">
              <li className="flex items-center gap-2"><ShieldCheck size={14} className="text-success" /> Server-verified scores</li>
              <li className="flex items-center gap-2"><Compass size={14} className="text-cyan" /> 100% original games</li>
            </ul>
          </div>
          {COLS.map((c) => (
            <div key={c.title}>
              <h3 className="mb-3 font-display text-sm font-semibold uppercase tracking-wider text-fg/80">{c.title}</h3>
              <ul className="space-y-2">
                {c.links.map(([label, href]) => (
                  <li key={href}><Link href={href} className="text-sm text-muted transition-colors hover:text-fg">{label}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-line py-5 text-center text-xs text-muted">© {new Date().getFullYear()} PlayNexus. All games on PlayNexus are original works.</div>
      </div>
    </footer>
  );
}
