"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useMe } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { ROLE_LABEL, useAdminMe, type Permission } from "@/lib/admin";
import { Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button, LinkButton } from "@/components/ui/button";

export const ADMIN_NAV: { href: string; label: string; perm: Permission }[] = [
  { href: "/admin", label: "Overview", perm: "admin.dashboard" },
  { href: "/admin/games", label: "Games", perm: "games.manage" },
  { href: "/admin/users", label: "Users", perm: "users.view" },
  { href: "/admin/reports", label: "Reports", perm: "reports.review" },
  { href: "/admin/tournaments", label: "Tournaments", perm: "tournaments.manage" },
  { href: "/admin/league", label: "League data", perm: "league.manage" },
  { href: "/admin/content", label: "Content", perm: "content.manage" },
  { href: "/admin/audit", label: "Audit log", perm: "audit.view" },
];

const shell = "mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-6 px-4 pb-12 pt-4 sm:px-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pt-10";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading } = useMe();
  const pathname = usePathname();
  const router = useRouter();
  const staff = useAdminMe(!!me);
  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, me, pathname, router]);

  if (isLoading || !me || staff.isLoading) {
    return <div className={shell} role="status" aria-busy="true"><span className="sr-only">Loading…</span><Skeleton className="hidden h-72 lg:block" /><Skeleton className="h-72" /></div>;
  }
  const perms: Permission[] = staff.data?.permissions ?? [];
  if (!perms.includes("admin.dashboard")) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState mascot="lost" title="Staff only" description="Your account doesn't have access to the admin pages." action={<LinkButton href="/" variant="secondary">Back to the games</LinkButton>} />
      </div>
    );
  }
  const current = ADMIN_NAV.filter((n) => n.href !== "/admin").find((n) => pathname.startsWith(n.href)) ?? ADMIN_NAV[0];
  const allowed = perms.includes(current.perm);

  return (
    <div className={shell}>
      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className="mb-5 hidden items-center justify-between gap-2 border-b border-line pb-4 lg:flex">
          <span className="font-display text-xl font-semibold">Admin</span>
          <Badge>{ROLE_LABEL[staff.data!.role]}</Badge>
        </div>
        <nav aria-label="Admin sections" className="no-scrollbar -mx-4 flex gap-5 overflow-x-auto border-b border-line px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:gap-0 lg:border-0 lg:px-0">
          {ADMIN_NAV.filter((n) => perms.includes(n.perm)).map(({ href, label }) => {
            const active = href === current.href;
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px flex h-11 shrink-0 items-center whitespace-nowrap border-b-2 text-sm font-medium transition-colors duration-150",
                  "lg:mb-0 lg:h-10 lg:border-b-0 lg:border-l-2 lg:pl-3",
                  active ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
                )}>
                {label}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="min-w-0">
        {allowed ? children : <EmptyState mascot="lost" title="Not for your role" description={`${ROLE_LABEL[staff.data!.role]} accounts can't open this section.`} />}
      </div>
    </div>
  );
}

export function AdminHeading({ title, subtitle, action }: { title: string; subtitle?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-2xl">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

/** Previous / next buttons for client-side lists (admin and account data aren't crawlable, so no links). */
export function PageButtons({ page, totalPages, onPage, busy }: { page: number; totalPages: number; onPage: (p: number) => void; busy?: boolean }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3 text-sm sm:justify-end">
      <Button size="sm" variant="secondary" disabled={page <= 1 || busy} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="tabular-nums text-muted" aria-live="polite">Page {page} of {totalPages}</span>
      <Button size="sm" variant="secondary" disabled={page >= totalPages || busy} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  );
}
