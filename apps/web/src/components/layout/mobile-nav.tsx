"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { Sheet } from "@/components/ui/dialog";
import { LinkButton } from "@/components/ui/button";
import { MOBILE_NAV, MORE_ICON, SITE_LINKS, isActive } from "./nav-items";
import { ThemeSwitch } from "./theme-toggle";

/**
 * Phone/tablet tab bar (below lg). 56px + the bottom safe area; the page reserves the same space via
 * --mobile-nav-h (globals.css) so it never covers content. Hidden on /play/* (full-screen games).
 */
export function MobileNav() {
  const pathname = usePathname();
  const { data: me } = useMe();
  const [more, setMore] = useState(false);
  const [openPath, setOpenPath] = useState(pathname);
  if (pathname !== openPath) { setOpenPath(pathname); setMore(false); }
  if (pathname.startsWith("/play/")) return null;
  const tab = "flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors duration-150";
  const moreActive = !MOBILE_NAV.some((n) => isActive(pathname, n.href));
  const MoreIcon = MORE_ICON;
  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden" aria-label="Sections">
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {MOBILE_NAV.map((n) => {
            const active = isActive(pathname, n.href);
            const Icon = n.icon;
            return (
              <li key={n.href}>
                <Link href={n.href} className={cn(tab, active ? "text-accent" : "text-muted hover:text-fg")} aria-current={active ? "page" : undefined}>
                  <Icon size={20} strokeWidth={1.75} aria-hidden />
                  {n.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more} className={cn(tab, "w-full", moreActive && pathname !== "/" ? "text-accent" : "text-muted hover:text-fg")}>
              <MoreIcon size={20} strokeWidth={1.75} aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} title="Everything else">
        {!me && (
          <div className="mb-5 flex gap-2">
            <LinkButton href="/register" className="flex-1">Sign up</LinkButton>
            <LinkButton href="/login" variant="secondary" className="flex-1">Log in</LinkButton>
          </div>
        )}
        {me && (
          <ul className="mb-5 grid grid-cols-2 gap-x-4 border-b border-line pb-4">
            {[["Dashboard", "/dashboard"], ["Profile", `/u/${me.username}`], ["Favorites", "/favorites"], ["Friends", "/friends"], ["History", "/history"], ["Settings", "/settings"]].map(([label, href]) => (
              <li key={href}><Link href={href} onClick={() => setMore(false)} className="flex min-h-11 items-center text-[0.9375rem] font-medium hover:text-accent">{label}</Link></li>
            ))}
          </ul>
        )}
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-line pb-4">
          <p className="text-sm font-medium">Theme</p>
          <ThemeSwitch />
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-5">
          {SITE_LINKS.slice(0, 2).map((c) => (
            <div key={c.title}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-subtle">{c.title}</p>
              <ul>
                {c.links.map(([label, href]) => (
                  <li key={href}><Link href={href} onClick={() => setMore(false)} className={cn("flex min-h-11 items-center text-[0.9375rem] hover:text-accent", isActive(pathname, href) ? "text-accent" : "text-fg/90")}>{label}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Sheet>
    </>
  );
}
