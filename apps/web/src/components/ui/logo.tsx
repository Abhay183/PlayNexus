import Link from "next/link";

/**
 * PlayNexus mark: a play shape cut from a rounded tile, with a small offset square for the "nexus" where
 * players meet. Coloured by tokens so it follows the light/dark theme. Pure SVG, original artwork.
 */
export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden className={className}>
      <rect x="0" y="0" width="40" height="40" rx="10" className="fill-accent" />
      <path d="M14 11.8c0-1.5 1.6-2.4 2.9-1.6l12.6 7.9c1.2.8 1.2 2.5 0 3.3l-12.6 7.9c-1.3.8-2.9-.1-2.9-1.6Z" className="fill-accent-ink" />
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
