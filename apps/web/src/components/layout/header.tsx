"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Flame, Heart, LayoutDashboard, LogOut, Search, Settings, Shield, User } from "lucide-react";
import { signedInHint, useMe, useLogout } from "@/lib/hooks";
import { cn, formatNumber } from "@/lib/format";
import { Logo } from "@/components/ui/logo";
import { Avatar } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { MAIN_NAV, isActive } from "./nav-items";
import { MessagesLink, NotificationBell, RealtimeBridge, headerIconClass } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";

/** Site search field: submits to /games?q=… */
export function SearchBox({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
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
      <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle transition-colors group-focus-within/search:text-fg" aria-hidden />
      <input
        type="search"
        enterKeyHint="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        maxLength={80}
        autoFocus={autoFocus}
        onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); onDone?.(); } }}
        placeholder="Search 30+ games by name or genre"
        aria-label="Search games"
        className={cn(
          "h-12 w-full rounded-lg border border-line-strong bg-card pl-11 pr-24 text-base text-fg transition-colors duration-150 [&::-webkit-search-cancel-button]:hidden",
          "placeholder:text-subtle focus:border-fg/40 focus:outline-none",
        )}
      />
      <button type="submit" className="absolute right-1.5 top-1/2 h-9 -translate-y-1/2 rounded-md bg-fg px-3.5 text-sm font-semibold text-bg transition-opacity hover:opacity-85">Search</button>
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
  const item = "flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm text-fg/90 transition-colors hover:bg-fg/[0.05] hover:text-fg focus-visible:outline-offset-0 [&_svg]:text-subtle";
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
      <button ref={button} type="button" onClick={() => setOpen((o) => !o)} className={cn("ml-1 grid h-9 w-9 place-items-center rounded-full pointer-coarse:h-11 pointer-coarse:w-11", open && "ring-2 ring-fg/30")} aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar src={me.profile?.avatarUrl} name={me.username} size={30} />
      </button>
      {open && (
        <div role="menu" aria-label="Account" onKeyDown={onMenuKey} className="absolute right-0 top-[calc(100%+8px)] z-50 w-[17rem] max-w-[calc(100vw-24px)] animate-fade overflow-hidden rounded-xl border border-line bg-card shadow-[var(--shadow-float)]">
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

/** Search panel under the header: opened by the search button or the "/" key. */
function SearchPanel({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 top-[calc(4rem+env(safe-area-inset-top))] z-30 bg-fg/20 animate-fade" onClick={onClose} aria-hidden />
      <div id="header-search" className="absolute inset-x-0 top-full z-40 border-b border-line bg-bg animate-fade">
        <div className="mx-auto max-w-2xl px-4 py-5 sm:px-6">
          <SearchBox autoFocus onDone={onClose} />
          <p className="mt-3 text-xs text-subtle">Press Enter to search · Esc to close</p>
        </div>
      </div>
    </>
  );
}

export function Header() {
  const pathname = usePathname();
  const { data: me, isLoading } = useMe();
  // undefined until mounted (server render keeps the placeholder); then true only for a device that was signed in.
  const [hint, setHint] = useState<boolean | undefined>(undefined);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is browser-only; read after hydration
  useEffect(() => { setHint(signedInHint() === true); }, []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchPath, setSearchPath] = useState(pathname);
  if (pathname !== searchPath) { setSearchPath(pathname); setSearchOpen(false); }

  // "/" opens search from anywhere, unless the player is typing or a game has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest("canvas, [data-game-root]"))) return;
      e.preventDefault();
      setSearchOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Logo responsive />
        {/* min-w-0 + overflow-hidden: if the window is ever too narrow, links clip instead of sliding under the buttons. */}
        <nav className="ml-4 hidden h-full min-w-0 flex-1 items-stretch gap-0.5 overflow-hidden lg:flex xl:ml-6" aria-label="Main">
          {MAIN_NAV.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  "relative flex shrink-0 items-center whitespace-nowrap px-2 text-[0.875rem] font-medium transition-colors duration-150 xl:px-2.5 xl:text-[0.9375rem]",
                  "after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:transition-colors xl:after:inset-x-2.5",
                  active ? "text-fg after:bg-accent" : "text-muted after:bg-transparent hover:text-fg",
                )}
                aria-current={active ? "page" : undefined}
              >
                {"short" in n ? <><span className="xl:hidden">{n.short}</span><span className="hidden xl:inline">{n.label}</span></> : n.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => setSearchOpen((s) => !s)} aria-expanded={searchOpen} aria-controls="header-search" aria-keyshortcuts="/"
            className="hidden h-9 w-40 items-center gap-2 rounded-lg border border-line bg-card px-3 text-sm text-subtle transition-colors hover:border-line-strong hover:text-muted xl:flex">
            <Search size={16} aria-hidden /> <span className="flex-1 text-left">Search</span>
            <Kbd className="h-5 min-w-5 px-1 text-[11px]">/</Kbd>
          </button>
          <button type="button" className={cn(headerIconClass, "xl:hidden")} onClick={() => setSearchOpen((s) => !s)} aria-expanded={searchOpen} aria-controls="header-search" aria-label="Search games">
            <Search size={19} strokeWidth={1.9} />
          </button>
          <ThemeToggle className={headerIconClass} />
          {/* While /auth/me is on its way (a sleeping API can take a minute), visitors who weren't signed in last time
              get Log in / Sign up straight away; only a returning signed-in player sees the placeholder. */}
          {isLoading && hint !== false ? (
            <div className="skeleton ml-1 h-9 w-24 rounded-lg" />
          ) : me ? (
            <>
              <RealtimeBridge />
              <MessagesLink />
              <NotificationBell />
              <UserMenu />
            </>
          ) : (
            <>
              <LinkButton href="/login" variant="ghost" size="sm" className="ml-1 hidden min-[400px]:inline-flex">Log in</LinkButton>
              <LinkButton href="/register" size="sm">Sign up</LinkButton>
            </>
          )}
        </div>
        {searchOpen && <SearchPanel onClose={() => setSearchOpen(false)} />}
      </div>
    </header>
  );
}
