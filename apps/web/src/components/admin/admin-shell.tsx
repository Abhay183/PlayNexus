"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ClipboardList, Database, Flag, History, Gamepad2, LayoutDashboard, Megaphone, ShieldAlert, Trophy, Users } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { ROLE_LABEL, useAdminMe, type Permission } from "@/lib/admin";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";

export const ADMIN_NAV: { href: string; label: string; icon: typeof Users; perm: Permission }[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, perm: "admin.dashboard" },
  { href: "/admin/games", label: "Games", icon: Gamepad2, perm: "games.manage" },
  { href: "/admin/users", label: "Users", icon: Users, perm: "users.view" },
  { href: "/admin/reports", label: "Reports", icon: Flag, perm: "reports.review" },
  { href: "/admin/tournaments", label: "Tournaments", icon: Trophy, perm: "tournaments.manage" },
  { href: "/admin/league", label: "League data", icon: Database, perm: "league.manage" },
  { href: "/admin/history", label: "History data", icon: History, perm: "history.manage" },
  { href: "/admin/content", label: "Content", icon: Megaphone, perm: "content.manage" },
  { href: "/admin/audit", label: "Audit log", icon: ClipboardList, perm: "audit.view" },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading } = useMe();
  const pathname = usePathname();
  const router = useRouter();
  const staff = useAdminMe(!!me);
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, pathname, router]);

  if (isLoading || !me || staff.isLoading) {
    return <div className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6"><div className="skeleton h-40 rounded-2xl" /></div>;
  }
  const perms: Permission[] = staff.data?.permissions ?? [];
  if (!perms.includes("admin.dashboard")) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState icon={<ShieldAlert size={26} />} title="Staff only" description="Your account doesn't have access to the admin panel." action={<LinkButton href="/">Back to home</LinkButton>} />
      </div>
    );
  }
  const current = ADMIN_NAV.filter((n) => n.href !== "/admin").find((n) => pathname.startsWith(n.href)) ?? ADMIN_NAV[0];
  const allowed = perms.includes(current.perm);

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="mb-3 hidden items-center justify-between rounded-xl border border-line bg-card p-3 lg:flex">
          <span className="font-display text-sm font-semibold">Admin panel</span>
          <Badge tone="violet">{ROLE_LABEL[staff.data!.role]}</Badge>
        </div>
        <nav aria-label="Admin" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
          {ADMIN_NAV.filter((n) => perms.includes(n.perm)).map(({ href, label, icon: Icon }) => {
            const active = href === current.href;
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={cn("flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors", active ? "bg-violet/15 text-fg" : "text-muted hover:bg-white/5 hover:text-fg")}>
                <Icon size={17} /> {label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="min-w-0">
        {allowed ? children : <EmptyState icon={<ShieldAlert size={26} />} title="Not permitted" description="Your role can't open this section." />}
      </div>
    </div>
  );
}

export function AdminHeading({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** Numbered page buttons for client-side lists (admin data isn't crawlable, so no links). */
export function PageButtons({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-2 text-sm">
      <button className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="text-muted">Page {page} of {totalPages}</span>
      <button className="rounded-lg border border-line px-3 py-1.5 disabled:opacity-40" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}
