/** Decorative bracket lines + trophy for the tournaments hero. Original inline SVG. */
export function BracketArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 200" className={className} aria-hidden fill="none">
      <defs>
        <linearGradient id="tb-line" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#805CFF" stopOpacity="0.15" />
          <stop offset="1" stopColor="#00D4FF" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id="tb-cup" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFD36B" />
          <stop offset="1" stopColor="#FFB547" />
        </linearGradient>
      </defs>
      <g stroke="url(#tb-line)" strokeWidth="2" strokeLinecap="round">
        {[20, 60, 100, 140].map((y, i) => <path key={y} d={`M10 ${y} H70 V${i % 2 ? y - 20 : y + 20} H90`} />)}
        <path d="M90 40 H130 V80 H150" /><path d="M90 120 H130 V80" />
        <path d="M10 180 H70 V160 H90" /><path d="M90 160 H130 V140" />
        <path d="M150 80 H190 V100 H215" />
      </g>
      <g fill="#171D2E" stroke="#252D44">
        {[20, 60, 100, 140, 180].map((y) => <rect key={y} x="4" y={y - 7} width="36" height="14" rx="4" />)}
      </g>
      <g transform="translate(222 58)">
        <circle cx="42" cy="42" r="46" fill="#FFB547" opacity="0.08" />
        <path d="M18 8 H66 V30 C66 46 55 58 42 58 C29 58 18 46 18 30 Z" fill="url(#tb-cup)" />
        <path d="M18 14 H6 C6 30 12 38 20 38" stroke="#FFB547" strokeWidth="5" fill="none" />
        <path d="M66 14 H78 C78 30 72 38 64 38" stroke="#FFB547" strokeWidth="5" fill="none" />
        <rect x="36" y="58" width="12" height="12" fill="#FFB547" />
        <rect x="24" y="70" width="36" height="9" rx="3" fill="#FFD36B" />
        <path d="M42 18 L45.5 26 L54 26.6 L47.5 32 L49.6 40.4 L42 35.8 L34.4 40.4 L36.5 32 L30 26.6 L38.5 26 Z" fill="#fff" opacity="0.85" />
      </g>
    </svg>
  );
}
