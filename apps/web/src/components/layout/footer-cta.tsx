"use client";
import { usePathname } from "next/navigation";

// Pages where a "go play" banner is noise: auth flows, private account areas, admin and the game player itself.
const HIDE = [/^\/(login|register|forgot-password|reset-password|verify-email)/, /^\/(messages|settings|notifications|friends|admin|play)(\/|$)/];

export function FooterCtaGate({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return HIDE.some((r) => r.test(path)) ? null : <>{children}</>;
}
