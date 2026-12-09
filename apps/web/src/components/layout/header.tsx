"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Flame, Heart, LogOut, Search, Settings, Shield, User, X, LayoutDashboard } from "lucide-react";
import { useMe, useLogout } from "@/lib/hooks";
import { cn, formatNumber } from "@/lib/format";
import { Logo } from "@/components/ui/logo";
import { Avatar } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { MAIN_NAV, isActive } from "./nav-items";
import { MessagesLink, NotificationBell, RealtimeBridge } from "./notification-bell";

function SearchBox({ onDone, autoFocus, shortcut = false }: { onDone?: () => void; autoFocus?: boolean; shortcut?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  // "/" focuses the header search (like most sites), unless the user is typing somewhere or a game has focus.
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest("canvas, [data-game-root]"))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut]);
  return (
    <form
      role="search"
      className="group/search relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        const term = q.trim();
        router.push(term ? `/games?q=${encodeURIComponent(term)}` : "/games");
        onDone?.();
      }}
    >
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted transition-colors group-focus-within/search:text-violet-soft" aria-hidden />
      <input
        ref={input}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        maxLength={80}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); e.currentTarget.blur(); onDone?.(); } }}
        placeholder="Search games"
        aria-label="Search games"
        aria-keyshortcuts={shortcut ? "/" : undefined}
        className={cn(
          "h-10 w-full rounded-full border border-white/10 bg-white/[0.04] pl-9 text-sm text-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-[border-color,background-color,box-shadow]",
          "placeholder:text-muted/80 hover:border-white/20 hover:bg-white/[0.06] focus:border-violet/70 focus:bg-[#0d1122] focus:outline-none focus:ring-4 focus:ring-violet/20 focus-visible:rounded-full! focus-visible:outline-none!",
          shortcut ? "pr-10" : "pr-4",
        )}
      />
      {shortcut && !focused && !q && <Kbd className="pointer-events-none absolute right-2.5 top-1/2 h-5 min-w-5 -translate-y-1/2 px-1 text-[11px] text-muted">/</Kbd>}
    </form>
  );
}

function UserMenu() {
  const { data: me } = useMe();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [menuPath, setMenuPath] = useState(pathname);
  if (pathname !== menuPath) { setMenuPath(pathname); setOpen(false); }
  useEffect(() => {
    if (!open) return;
    // Capture-phase pointerdown: fires for mouse, touch and pen, and still fires when a game
    // canvas calls preventDefault (which suppresses the legacy mousedown event).
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const blur = () => setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    window.addEventListener("blur", blur);
    window.addEventListener("resize", blur);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("blur", blur);
      window.removeEventListener("resize", blur);
    };
  }, [open]);
  if (!me) return null;
  const staff = me.role !== "USER";
  const item = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-fg/85 transition-colors hover:bg-white/[0.06] hover:text-fg [&_svg]:text-muted hover:[&_svg]:text-violet-soft";
  const closeMenu = () => setOpen(false);
  const name = me.profile?.displayName ?? me.username;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className={cn("flex items-center gap-2 rounded-full p-0.5 transition-shadow hover:ring-2 hover:ring-violet/40", open && "ring-2 ring-violet/60")} aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar src={me.profile?.avatarUrl} name={me.username} size={34} />
      </button>
      {open && (
        <div role="menu" aria-label="Account" className="absolute right-0 top-[calc(100%+10px)] z-50 w-[17rem] origin-top-right animate-zoom overflow-hidden rounded-2xl border border-white/10 bg-[#11162a] shadow-[0_24px_60px_-12px_rgb(0_0_0/0.85)] ring-1 ring-black/40">
          <div className="relative overflow-hidden border-b border-white/[0.07] p-4">
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-violet/25 via-transparent to-cyan/10" aria-hidden />
            <div className="relative flex items-center gap-3">
              <Avatar src={me.profile?.avatarUrl} name={me.username} size={44} />
              <div className="min-w-0">
                <p className="truncate font-display font-semibold">{name}</p>
                <p className="truncate text-xs text-muted">@{me.username}</p>
              </div>
            </div>
            {me.stats && (
              <div className="relative mt-3 flex items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-md bg-violet/20 px-2 py-0.5 font-semibold text-violet-soft ring-1 ring-inset ring-violet/30">Level {me.stats.level}</span>
                <span className="text-muted">{formatNumber(me.stats.xp)} XP</span>
                {me.stats.currentStreak > 0 && <span className="ml-auto inline-flex items-center gap-1 text-warning"><Flame size={13} /> {me.stats.currentStreak}-day streak</span>}
              </div>
            )}
          </div>
          <div className="p-1.5">
            <Link role="menuitem" onClick={closeMenu} className={item} href="/dashboard"><LayoutDashboard size={16} /> Dashboard</Link>
            <Link role="menuitem" onClick={closeMenu} className={item} href={`/u/${me.username}`}><User size={16} /> Public profile</Link>
            <Link role="menuitem" onClick={closeMenu} className={item} href="/favorites"><Heart size={16} /> Favorites</Link>
            <Link role="menuitem" onClick={closeMenu} className={item} href="/settings"><Settings size={16} /> Settings</Link>
            {staff && <Link role="menuitem" onClick={closeMenu} className={item} href="/admin"><Shield size={16} /> Admin panel</Link>}
          </div>
          <div className="border-t border-white/[0.07] p-1.5">
            <button role="menuitem" className={cn(item, "w-full text-danger hover:bg-danger/10 hover:text-danger [&_svg]:text-danger hover:[&_svg]:text-danger")} onClick={() => { closeMenu(); logout.mutate(); }}>
              <LogOut size={16} /> Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const pathname = usePathname();
  const { data: me, isLoading } = useMe();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchPath, setSearchPath] = useState(pathname);
  if (pathname !== searchPath) { setSearchPath(pathname); setSearchOpen(false); }

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#090b14]/[0.92] shadow-[0_8px_30px_-12px_rgb(0_0_0/0.7)] backdrop-blur-xl backdrop-saturate-150">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-violet/50 to-transparent" aria-hidden />
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-2 px-3 sm:gap-4 sm:px-6">
        <Logo responsive />
        <nav className="ml-3 hidden min-w-0 items-center gap-0.5 lg:flex xl:ml-6" aria-label="Main">
          {MAIN_NAV.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                title={"short" in n ? n.label : undefined}
                className={cn(
                  "relative flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[13.5px] font-medium tracking-[-0.01em] transition-colors xl:px-3",
                  active ? "bg-white/[0.07] text-fg shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]" : "text-muted hover:bg-white/[0.04] hover:text-fg",
                )}
                aria-current={active ? "page" : undefined}
              >
                {"short" in n ? n.short : n.label}
                {active && <span className="absolute inset-x-4 -bottom-[14px] h-0.5 rounded-full bg-gradient-to-r from-violet to-cyan shadow-[0_0_12px_#805CFF]" aria-hidden />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto hidden w-52 shrink-0 xl:block 2xl:w-64"><SearchBox shortcut /></div>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5 xl:ml-3">
          <button className="grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-fg xl:hidden" onClick={() => setSearchOpen((s) => !s)} aria-label={searchOpen ? "Close search" : "Search"}>
            {searchOpen ? <X size={20} /> : <Search size={20} />}
          </button>
          {isLoading ? (
            <div className="skeleton h-9 w-24 rounded-lg" />
          ) : me ? (
            <>
              <Link href="/favorites" className="hidden h-10 w-10 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-fg sm:grid" aria-label="Favorites"><Heart size={19} /></Link>
              <RealtimeBridge />
              <MessagesLink />
              <NotificationBell />
              <UserMenu />
            </>
          ) : (
            <>
              <LinkButton href="/login" variant="ghost" size="sm" className="hidden sm:inline-flex">Log in</LinkButton>
              <LinkButton href="/register" size="sm">Sign up</LinkButton>
            </>
          )}
        </div>
      </div>
      {searchOpen && <div className="border-t border-white/[0.06] px-4 py-3 xl:hidden"><div className="mx-auto max-w-xl"><SearchBox autoFocus onDone={() => setSearchOpen(false)} /></div></div>}
    </header>
  );
}
