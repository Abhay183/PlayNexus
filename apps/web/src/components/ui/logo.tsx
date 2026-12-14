import Link from "next/link";

/**
 * PlayNexus mark: a play triangle drawn as three linked nodes ("play" + "nexus") on a flat amber tile.
 * Pure SVG, original artwork.
 */
export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden className={className}>
      <rect x="0" y="0" width="40" height="40" rx="6" fill="#FFB000" />
      <path d="M14.5 12 28 20 14.5 28Z" fill="none" stroke="#111" strokeWidth="2.6" strokeLinejoin="round" />
      <circle cx="14.5" cy="12" r="3.3" fill="#111" />
      <circle cx="28" cy="20" r="3.3" fill="#111" />
      <circle cx="14.5" cy="28" r="3.3" fill="#111" />
    </svg>
  );
}

export function Logo({ compact = false, responsive = false }: { compact?: boolean; responsive?: boolean }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2 rounded pointer-coarse:min-h-11" aria-label="PlayNexus home">
      <LogoMark />
      {!compact && (
        <span className={`font-display text-[1.625rem] font-bold leading-none tracking-[0.005em] ${responsive ? "hidden min-[360px]:inline" : ""}`}>
          PlayNexus
        </span>
      )}
    </Link>
  );
}
