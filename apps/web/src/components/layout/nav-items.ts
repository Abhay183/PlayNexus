import { Compass, Gamepad2, Home, Orbit, Shield, Swords, Trophy, Users } from "lucide-react";

/** Only sections that are implemented appear here – no dead links. */
export const MAIN_NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/games", label: "Explore Games", short: "Explore", icon: Compass },
  { href: "/worlds", label: "Worlds", icon: Orbit },
  { href: "/multiplayer", label: "Multiplayer", icon: Users },
  { href: "/tournaments", label: "Tournaments", icon: Swords },
  { href: "/league", label: "Cricket League", short: "League", icon: Shield },
  { href: "/leaderboards", label: "Leaderboards", icon: Trophy },
] as const;

export const MOBILE_NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/games", label: "Explore", icon: Compass },
  { href: "/multiplayer", label: "Multiplayer", icon: Users },
  { href: "/leaderboards", label: "Ranks", icon: Trophy },
  { href: "/dashboard", label: "Profile", icon: Gamepad2 },
] as const;

export const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
