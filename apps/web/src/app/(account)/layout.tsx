"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Award, Bell, Heart, History, LayoutDashboard, MessageCircle, Settings, User, Users } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { Avatar, ProgressBar } from "@/components/ui/primitives";

const ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/history", label: "Gaming History", icon: History },
  { href: "/favorites", label: "Favorites", icon: Heart },
  { href: "/achievements", label: "Achievements", icon: Award },
  { href: "/friends", label: "Friends", icon: Users },
  { href: "/messages", label: "Messages", icon: MessageCircle },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading } = useMe();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, pathname, router]);

  if (isLoading || !me) {
    return (
      <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)]" role="status" aria-busy="true">
        <span className="sr-only">Loading your account…</span>
        <div className="hidden space-y-2 lg:block">
          <div className="skeleton mb-3 h-28 rounded-xl" />
          {ITEMS.map((i) => <div key={i.href} className="skeleton h-10 rounded-lg" />)}
        </div>
        <div className="space-y-6">
          <div className="space-y-2"><div className="skeleton h-8 w-56 rounded-lg" /><div className="skeleton h-4 w-80 max-w-full rounded" /></div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28 rounded-2xl" />)}</div>
          <div className="grid gap-6 lg:grid-cols-2"><div className="skeleton h-72 rounded-2xl" /><div className="skeleton h-72 rounded-2xl" /></div>
        </div>
      </div>
    );
  }
  const xp = me.stats?.xp ?? 0;
  const level = me.stats?.level ?? 1;
  const floor = 50 * level * (level - 1), next = 50 * (level + 1) * level;

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="mb-3 hidden rounded-xl border border-line bg-card p-4 lg:block">
          <div className="flex items-center gap-3">
            <Avatar src={me.profile?.avatarUrl} name={me.username} size={44} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{me.profile?.displayName ?? me.username}</p>
              <p className="text-xs text-muted">Level {level} · {xp} XP</p>
            </div>
          </div>
          <ProgressBar value={(xp - floor) / (next - floor)} className="mt-3" />
        </div>
        <nav aria-label="Account" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
          {ITEMS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}
              className={cn("flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors", pathname === href ? "bg-violet/15 text-fg" : "text-muted hover:bg-white/5 hover:text-fg")}>
              <Icon size={17} /> {label}
            </Link>
          ))}
          <Link href={`/u/${me.username}`} className="flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-white/5 hover:text-fg"><User size={17} /> Public profile</Link>
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
