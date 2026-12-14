"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Flame, Heart, LayoutDashboard, LogOut, Search, Settings, Shield, User, X } from "lucide-react";
import { useMe, useLogout } from "@/lib/hooks";
import { cn, formatNumber } from "@/lib/format";
import { Logo } from "@/components/ui/logo";
import { Avatar } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { MAIN_NAV, isActive } from "./nav-items";
import { MessagesLink, NotificationBell, RealtimeBridge, headerIconClass } from "./notification-bell";

/** Site search: submits to /games?q=… "/" focuses it (unless typing or a game has focus). */
export function SearchBox({ onDone, autoFocus, shortcut = false }: { onDone?: () => void; autoFocus?: boolean; shortcut?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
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
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle transition-colors group-focus-within/search:text-fg" aria-hidden />
      <input
        ref={input}
        type="search"
        enterKeyHint="search"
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
          "h-10 w-full rounded border border-line bg-bg-2 pl-9 text-sm text-fg transition-colors duration-150 [&::-webkit-search-cancel-button]:hidden",
          "placeholder:text-subtle hover:border-line-strong focus:border-accent focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent pointer-coarse:h-11",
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
  const button = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const [menuPath, setMenuPath] = useState(pathname);
  if (pathname !== menuPath) { setMenuPath(pathname); setOpen(false); }
  useEffect(() => {
    if (!open) return;
    // Capture-phase pointerdown: fires for mouse, touch and pen, and still fires when a game
    // canvas calls preventDefault (which suppresses the legacy mousedown event).
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    const blur = () => setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    window.addEventListener("blur", blur);
    window.addEventListener("resize", blur);
    // Move focus into the menu so keyboard users land on the first item.
    ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("blur", blur);
      window.removeEventListener("resize", blur);
    };
  }, [open]);
  if (!me) return null;
  const staff = me.role !== "USER";
  const item = "flex min-h-10 items-center gap-3 rounded px-3 py-2 text-sm text-fg/90 transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-offset-0 [&_svg]:text-subtle";
  const closeMenu = () => setOpen(false);
  const name = me.profile?.displayName ?? me.username;
  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };
  return (
    <div className="relative" ref={ref}>
      <button ref={button} type="button" onClick={() => setOpen((o) => !o)} className={cn("grid h-10 w-10 place-items-center rounded-full pointer-coarse:h-11 pointer-coarse:w-11", open && "ring-2 ring-accent")} aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar src={me.profile?.avatarUrl} name={me.username} size={32} />
      </button>
      {open && (
        <div role="menu" aria-label="Account" onKeyDown={onMenuKey} className="absolute right-0 top-[calc(100%+8px)] z-50 w-[17rem] max-w-[calc(100vw-24px)] animate-fade overflow-hidden rounded-md border border-line-strong bg-bg-2 shadow-[var(--shadow-float)]">
          <div className="border-b border-line p-4">
            <div className="flex items-center gap-3">
              <Avatar src={me.profile?.avatarUrl} name={me.username} size={40} />
              <div className="min-w-0">
                <p className="truncate font-semibold">{name}</p>
                <p className="truncate text-xs text-muted">@{me.username}</p>
              </div>
            </div>
            {me.stats && (
              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted">
                <span><span className="font-semibold text-fg">Level {me.stats.level}</span> · {formatNumber(me.stats.xp)} XP</span>
                {me.stats.currentStreak > 0 && <span className="inline-flex items-center gap-1 text-accent"><Flame size={13} aria-hidden /> {me.stats.currentStreak}-day streak</span>}
              </p>
            )}
          </div>
          <div className="p-1.5">
            <Link role="menuitem" onClick={closeMenu} className={item} href="/dashboard"><LayoutDashboard size={16} aria-hidden /> Dashboard</Link>
            <Link role="menuitem" onClick={closeMenu} className={item} href={`/u/${me.username}`}><User size={16} aria-hidden /> Public profile</Link>
            <Link role="menuitem" onClick={closeMenu} className={item} href="/favorites"><Heart size={16} aria-hidden /> Favorites</Link>
            <Link role="menuitem" onClick={closeMenu} className={item} href="/settings"><Settings size={16} aria-hidden /> Settings</Link>
            {staff && <Link role="menuitem" onClick={closeMenu} className={item} href="/admin"><Shield size={16} aria-hidden /> Admin</Link>}
          </div>
          <div className="border-t border-line p-1.5">
            <button type="button" role="menuitem" className={cn(item, "w-full text-danger hover:text-danger [&_svg]:text-danger")} onClick={() => { closeMenu(); logout.mutate(); }}>
              <LogOut size={16} aria-hidden /> Log out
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
    <header className="sticky top-0 z-40 border-b border-line bg-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:h-16 lg:px-8">
        <Logo responsive />
        <nav className="ml-4 hidden h-full min-w-0 items-stretch gap-5 lg:flex xl:ml-8 xl:gap-6" aria-label="Main">
          {MAIN_NAV.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  "relative flex shrink-0 items-center whitespace-nowrap text-[0.9375rem] font-medium transition-colors duration-150",
                  active ? "text-fg" : "text-muted hover:text-fg",
                )}
                aria-current={active ? "page" : undefined}
              >
                {"short" in n ? <><span className="xl:hidden">{n.short}</span><span className="hidden xl:inline">{n.label}</span></> : n.label}
                {active && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" aria-hidden />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto hidden w-56 shrink-0 xl:block 2xl:w-64"><SearchBox shortcut /></div>
        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1 xl:ml-2">
          <button type="button" className={cn(headerIconClass, "xl:hidden")} onClick={() => setSearchOpen((s) => !s)} aria-expanded={searchOpen} aria-controls="header-search" aria-label={searchOpen ? "Close search" : "Search"}>
            {searchOpen ? <X size={20} /> : <Search size={20} />}
          </button>
          {isLoading ? (
            <div className="skeleton h-9 w-24 rounded" />
          ) : me ? (
            <>
              <Link href="/favorites" className={cn(headerIconClass, "hidden sm:grid")} aria-label="Favorites"><Heart size={19} /></Link>
              <RealtimeBridge />
              <MessagesLink />
              <NotificationBell />
              <UserMenu />
            </>
          ) : (
            <>
              <LinkButton href="/login" variant="ghost" size="sm" className="hidden min-[400px]:inline-flex">Log in</LinkButton>
              <LinkButton href="/register" size="sm">Sign up</LinkButton>
            </>
          )}
        </div>
      </div>
      {searchOpen && (
        <div id="header-search" className="border-t border-line px-4 py-3 sm:px-6 xl:hidden">
          <div className="mx-auto max-w-xl"><SearchBox autoFocus onDone={() => setSearchOpen(false)} /></div>
        </div>
      )}
    </header>
  );
}
