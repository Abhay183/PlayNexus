import Link from "next/link";
import { useId } from "react";

/**
 * PlayNexus mark: a play triangle drawn as a network of three linked nodes ("play" + "nexus")
 * on a violet→cyan tile. Pure SVG, original artwork.
 */
export function LogoMark({ size = 34, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden className={className}>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8B5CFF" />
          <stop offset=".55" stopColor="#5B6CFF" />
          <stop offset="1" stopColor="#00D4FF" />
        </linearGradient>
        <linearGradient id={`${id}-gl`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="11" fill={`url(#${id}-bg)`} />
      <rect x="1" y="1" width="38" height="38" rx="11" fill={`url(#${id}-gl)`} />
      <rect x="1.5" y="1.5" width="37" height="37" rx="10.5" fill="none" stroke="#fff" strokeOpacity=".22" />
      <path d="M15 12.5 28 20 15 27.5Z" fill="#fff" fillOpacity=".2" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="15" cy="12.5" r="3.1" fill="#fff" />
      <circle cx="28" cy="20" r="3.1" fill="#fff" />
      <circle cx="15" cy="27.5" r="3.1" fill="#fff" />
      <circle cx="28" cy="20" r="1.3" fill="#5B6CFF" />
    </svg>
  );
}

export function Logo({ compact = false, responsive = false }: { compact?: boolean; responsive?: boolean }) {
  return (
    <Link href="/" className="group flex shrink-0 items-center gap-2.5" aria-label="PlayNexus home">
      <LogoMark className="drop-shadow-[0_4px_14px_rgb(128_92_255/0.45)] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105" />
      {!compact && (
        <span className={`font-display text-[21px] font-extrabold leading-none tracking-[-0.03em] ${responsive ? "hidden min-[400px]:inline" : ""}`}>
          Play<span className="text-gradient">Nexus</span>
        </span>
      )}
    </Link>
  );
}
