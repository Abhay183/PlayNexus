import { Compass, Home, Menu, Shield, Users } from "lucide-react";

/** Only sections that are implemented appear here – no dead links. */
export const MAIN_NAV = [
  { href: "/games", label: "Games" },
  { href: "/challenges", label: "Challenges" },
  { href: "/multiplayer", label: "Multiplayer" },
  { href: "/league", label: "Cricket league", short: "League" },
  { href: "/tournaments", label: "Tournaments" },
  { href: "/leaderboards", label: "Leaderboards" },
] as const;

/** Phone tab bar. "More" opens a sheet with everything else (see mobile-nav.tsx). */
export const MOBILE_NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/games", label: "Games", icon: Compass },
  { href: "/multiplayer", label: "Multiplayer", icon: Users },
  { href: "/league", label: "League", icon: Shield },
] as const;
export const MORE_ICON = Menu;

/** Grouped links for the phone "More" sheet and the footer. */
export const SITE_LINKS = [
  { title: "Play", links: [["All games", "/games"], ["New games", "/new"], ["Trending", "/trending"], ["Categories", "/categories"], ["Worlds", "/worlds"], ["Find me a game", "/discover"], ["Multiplayer", "/multiplayer"]] },
  { title: "Compete", links: [["Cricket league", "/league"], ["Tournaments", "/tournaments"], ["Leaderboards", "/leaderboards"], ["Achievements", "/achievements"], ["Daily challenges", "/challenges"]] },
  { title: "PlayNexus", links: [["About", "/about"], ["Comfort and performance", "/preferences"], ["Help", "/help"], ["Contact", "/contact"]] },
  { title: "Legal", links: [["Privacy policy", "/privacy"], ["Terms and conditions", "/terms"]] },
] as const;

export const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
