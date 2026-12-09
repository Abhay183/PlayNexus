"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { MOBILE_NAV, isActive } from "./nav-items";

export function MobileNav() {
  const pathname = usePathname();
  const { data: me } = useMe();
  if (pathname.startsWith("/play/")) return null; // full-screen game
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.07] bg-[#090b14]/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Mobile">
      <ul className="grid grid-cols-5">
        {MOBILE_NAV.map((n) => {
          const href = n.href === "/dashboard" && !me ? "/login" : n.href;
          const active = isActive(pathname, n.href);
          const Icon = n.icon;
          return (
            <li key={n.href}>
              <Link href={href} className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", active ? "text-fg" : "text-muted")} aria-current={active ? "page" : undefined}>
                <Icon size={20} className={active ? "text-violet-soft" : undefined} />
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
