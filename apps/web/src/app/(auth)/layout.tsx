import Image from "next/image";
import { Gamepad2, ShieldCheck, Trophy, Users } from "lucide-react";
import { publicGet, TAGS } from "@/lib/server-api";
import type { GameCard } from "@/lib/types";
import { Logo } from "@/components/ui/logo";
import { Mascot } from "@/components/ui/mascot";

const PERKS = [
  { icon: Trophy, text: "Save every score and climb verified leaderboards", tone: "#FFB547" },
  { icon: Gamepad2, text: "Earn XP, level up and unlock achievements", tone: "#805CFF" },
  { icon: Users, text: "Add friends, chat and challenge them live", tone: "#00D4FF" },
  { icon: ShieldCheck, text: "Free forever – no pay-to-win, no downloads", tone: "#22C98A" },
];

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const list = await publicGet<{ items: GameCard[] }>("/games?pageSize=12&sort=popular", 300, [TAGS.games]);
  const art = (list?.items ?? []).filter((g) => g.thumbnailUrl).slice(0, 9);
  return (
    <div className="mx-auto grid min-h-[calc(100dvh-65px)] max-w-[1400px] items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1.1fr_minmax(0,460px)] lg:gap-16">
      {/* Showcase (desktop) */}
      <section aria-hidden className="relative hidden overflow-hidden rounded-3xl border border-white/[0.08] p-10 lg:block"
        style={{ background: "radial-gradient(80% 90% at 0% 0%, #805CFF40, transparent 60%), radial-gradient(70% 90% at 100% 100%, #00D4FF30, transparent 60%), #0f1426" }}>
        {art.length > 0 && (
          <div className="pointer-events-none absolute -right-16 -top-10 grid w-[70%] rotate-[-8deg] grid-cols-3 gap-3 opacity-50 [mask-image:linear-gradient(to_left,#000_30%,transparent)]">
            {art.map((g) => <Image key={g.slug} src={g.thumbnailUrl!} alt="" width={200} height={125} unoptimized className="aspect-[16/10] w-full rounded-xl object-cover ring-1 ring-white/10" />)}
          </div>
        )}
        <div className="pointer-events-none absolute bottom-6 right-8 hidden items-end xl:flex" aria-hidden>
          <Mascot pose="play" tone="cyan" size={110} className="-mr-6 mb-1 opacity-90" />
          <Mascot pose="wave" size={170} />
        </div>
        <div className="relative mt-48 max-w-md">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.2em] text-cyan">Your arcade, everywhere</p>
          <h2 className="font-display text-4xl font-bold leading-tight">Play more. Compete harder. <span className="text-gradient">Become legendary.</span></h2>
          <ul className="mt-8 space-y-3">
            {PERKS.map(({ icon: Icon, text, tone }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-fg/85">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: `${tone}1f`, color: tone }}><Icon size={17} /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Form */}
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex justify-center lg:hidden"><Logo /></div>
        <div className="rounded-3xl border border-white/10 bg-card/80 p-6 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.9)] backdrop-blur sm:p-8">{children}</div>
      </div>
    </div>
  );
}
