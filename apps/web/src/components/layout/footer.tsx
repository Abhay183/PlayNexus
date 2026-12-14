import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { Mascot } from "@/components/ui/mascot";
import { SITE_LINKS } from "./nav-items";

export function Footer() {
  return (
    // Bottom padding reserves the phone tab bar's height (0 on desktop) so it never covers the footer.
    <footer className="mt-20 border-t border-line bg-bg-2 pb-[var(--mobile-nav-h)]">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.6fr_repeat(4,1fr)] lg:px-8">
        <div className="sm:col-span-2 lg:col-span-1">
          <Logo />
          <p className="mt-4 max-w-xs text-sm text-muted">
            Free games that run in your browser. We make all of them ourselves, and scores are checked on our server before they reach a leaderboard.
          </p>
          <div className="mt-6 flex items-center gap-3">
            <Mascot pose="wave" size={52} float={false} />
            <p className="text-sm text-muted">That&apos;s Nexo. Nexo shows up when something is empty or broken.</p>
          </div>
        </div>
        {SITE_LINKS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-subtle">{c.title}</h2>
            <ul className="space-y-0.5">
              {c.links.map(([label, href]) => (
                <li key={href}><Link href={href} className="inline-flex min-h-8 items-center text-sm text-fg/80 transition-colors duration-150 hover:text-accent pointer-coarse:min-h-10">{label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-subtle sm:px-6 lg:px-8">© {new Date().getFullYear()} PlayNexus. Every game here is an original work.</p>
      </div>
    </footer>
  );
}
