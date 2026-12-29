import Link from "next/link";

/**
 * PlayNexus mark: a play triangle whose corners are nodes, with a fourth node linked off the tip – play, and the
 * nexus where players connect. Fixed brand colours (floodlight gold, deep ink) so it reads the same in both
 * themes; drawn for 16px and up. Original artwork; app/icon.svg and favicon.ico are the same drawing.
 */
export const MARK_GOLD = "#FFC23D";
export const MARK_INK = "#1C1300";
export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden className={className}>
      <rect width="40" height="40" rx="11" fill={MARK_GOLD} />
      <g fill={MARK_INK} stroke={MARK_INK} strokeLinejoin="round" strokeLinecap="round" transform="translate(1.2 0.6)">
        <path d="M12.5 11.5 L12.5 28.5 L27 20 Z" strokeWidth="3.6" />
        <circle cx="12.5" cy="11.5" r="3.3" stroke="none" />
        <circle cx="12.5" cy="28.5" r="3.3" stroke="none" />
        <circle cx="27" cy="20" r="3.3" stroke="none" />
        <path d="M27 20 L32.6 13.4" strokeWidth="2.2" fill="none" />
        <circle cx="32.6" cy="13.4" r="2.5" stroke="none" />
      </g>
    </svg>
  );
}

export function Logo({ compact = false, responsive = false }: { compact?: boolean; responsive?: boolean }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-lg pointer-coarse:min-h-11" aria-label="PlayNexus home">
      <LogoMark />
      {!compact && (
        <span className={`font-display text-[1.3125rem] font-bold leading-none tracking-[-0.02em] ${responsive ? "hidden min-[360px]:inline" : ""}`}>
          PlayNexus
        </span>
      )}
    </Link>
  );
}
