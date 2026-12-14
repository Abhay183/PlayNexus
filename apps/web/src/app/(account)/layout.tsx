"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useMe } from "@/lib/hooks";
import { cn, formatNumber } from "@/lib/format";
import { Avatar, ProgressBar, Skeleton } from "@/components/ui/primitives";

const ITEMS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/history", label: "History" },
  { href: "/favorites", label: "Favourites" },
  { href: "/achievements", label: "Achievements" },
  { href: "/friends", label: "Friends" },
  { href: "/messages", label: "Messages" },
  { href: "/notifications", label: "Notifications" },
  { href: "/settings", label: "Settings" },
];

const shell = "mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-6 px-4 pb-12 pt-4 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pt-10";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading } = useMe();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, pathname, router]);

  if (isLoading || !me) {
    return (
      <div className={shell} role="status" aria-busy="true">
        <span className="sr-only">Loading your account…</span>
        <div className="hidden space-y-3 lg:block">
          <Skeleton className="mb-6 h-20" />
          {ITEMS.map((i) => <Skeleton key={i.href} className="h-6 w-32" />)}
        </div>
        <div className="space-y-6">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-4 w-80 max-w-full" />
          <div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }
  const xp = me.stats?.xp ?? 0;
  const level = me.stats?.level ?? 1;
  const floor = 50 * level * (level - 1), next = 50 * (level + 1) * level;

  return (
    <div className={shell}>
      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className="mb-6 hidden border-b border-line pb-5 lg:block">
          <div className="flex items-center gap-3">
            <Avatar src={me.profile?.avatarUrl} name={me.username} size={40} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{me.profile?.displayName ?? me.username}</p>
              <p className="text-xs tabular-nums text-muted">Level {level} · {formatNumber(xp)} XP</p>
            </div>
          </div>
          <ProgressBar value={(xp - floor) / (next - floor)} className="mt-3" label={`Progress to level ${level + 1}`} />
        </div>
        <nav aria-label="Your account" className="no-scrollbar -mx-4 flex gap-5 overflow-x-auto border-b border-line px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:gap-0 lg:border-0 lg:px-0">
          {ITEMS.map(({ href, label }) => {
            const on = pathname === href;
            return (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}
                className={cn(
                  "-mb-px flex h-11 shrink-0 items-center whitespace-nowrap border-b-2 text-sm font-medium transition-colors duration-150",
                  "lg:mb-0 lg:h-10 lg:border-b-0 lg:border-l-2 lg:pl-3",
                  on ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
                )}>
                {label}
              </Link>
            );
          })}
          <Link href={`/u/${me.username}`} className="-mb-px flex h-11 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent text-sm font-medium text-muted transition-colors hover:text-fg lg:mb-0 lg:mt-3 lg:h-10 lg:border-b-0 lg:border-l-2 lg:border-t lg:border-t-line lg:pl-3">
            Your public profile
          </Link>
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
