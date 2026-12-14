import { useId } from "react";
import { cn } from "@/lib/format";

/**
 * "Nexo" – PlayNexus' original mascot: a small robot gamer with a headset.
 * Hand-built SVG (no third-party art). Poses/moods are for empty, error and celebration states.
 */
export type MascotPose = "wave" | "cheer" | "play" | "lost" | "oops" | "sleep";
/** "amber" is the default (site brand colour); the others are kept for existing call sites. */
export type MascotTone = "amber" | "violet" | "cyan" | "coral";

const TONES: Record<MascotTone, { body: [string, string]; arm: string; glow: string }> = {
  amber: { body: ["#FFB000", "#E58600"], arm: "#D98200", glow: "#FFD266" },
  violet: { body: ["#9B6BFF", "#5B5CFF"], arm: "#6F5BFF", glow: "#00D4FF" },
  cyan: { body: ["#2FE0FF", "#1C8BFF"], arm: "#1F9EFF", glow: "#B8FF5C" },
  coral: { body: ["#FF8A5C", "#FF4D6D"], arm: "#FF6264", glow: "#FFD25C" },
};

const SHOULDER_L = [72, 140] as const;
const SHOULDER_R = [128, 140] as const;
/** Arm angles in degrees; 0 = hanging straight down, positive swings the hand outward-left. */
const ARMS: Record<MascotPose, [number, number]> = {
  wave: [18, -118],
  cheer: [122, -122],
  play: [-4, 4],
  lost: [16, -16],
  oops: [112, -20],
  sleep: [8, -8],
};

function hand([sx, sy]: readonly [number, number], deg: number) {
  const r = (deg * Math.PI) / 180;
  const len = Math.abs(deg) > 90 ? 48 : 38; // raised arms reach past the (big) head
  return [sx - len * Math.sin(r), sy + len * Math.cos(r)] as const;
}

export function Mascot({ pose = "wave", tone = "amber", size = 160, className, float = true, title }: {
  pose?: MascotPose; tone?: MascotTone; size?: number; className?: string; float?: boolean; title?: string;
}) {
  const id = useId().replace(/:/g, "");
  const t = TONES[tone];
  const [aL, aR] = ARMS[pose];
  const hL = hand(SHOULDER_L, aL);
  const hR = hand(SHOULDER_R, aR);
  const eyeY = 82;
  const look = pose === "lost" ? 5 : 0;
  const happy = pose === "wave" || pose === "cheer";

  return (
    <svg
      viewBox="0 0 200 210" width={size} height={size * 1.05}
      className={cn("select-none overflow-visible", className)}
      role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={`${id}-head`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FAF7F0" /><stop offset="1" stopColor="#DCD5C8" /></linearGradient>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={t.body[0]} /><stop offset="1" stopColor={t.body[1]} /></linearGradient>
        <radialGradient id={`${id}-glow`}><stop offset="0" stopColor={t.glow} stopOpacity=".9" /><stop offset="1" stopColor={t.glow} stopOpacity="0" /></radialGradient>
      </defs>

      <ellipse cx="100" cy="200" rx="48" ry="7" fill="#000" opacity=".35" />

      <g className={float ? "animate-float" : undefined}>
        {/* Antenna */}
        <line x1="100" y1="36" x2="100" y2="16" stroke="#DCD5C8" strokeWidth="4" strokeLinecap="round" />
        <circle cx="100" cy="13" r="14" fill={`url(#${id}-glow)`} className="mascot-pulse" />
        <circle cx="100" cy="13" r="6" fill={t.glow} />

        {/* Feet + body */}
        <rect x="74" y="172" width="22" height="16" rx="8" fill={t.arm} />
        <rect x="104" y="172" width="22" height="16" rx="8" fill={t.arm} />
        <rect x="66" y="122" width="68" height="60" rx="24" fill={`url(#${id}-body)`} />
        <rect x="86" y="140" width="28" height="20" rx="7" fill="#151412" />
        <path d="M96 144.5 106 150 96 155.5Z" fill={t.glow} />

        {/* Arms (hand-wave rotates around the shoulder) */}
        <g strokeLinecap="round" stroke={t.arm} strokeWidth="14">
          <line x1={SHOULDER_L[0]} y1={SHOULDER_L[1]} x2={hL[0]} y2={hL[1]} />
          <g className={pose === "wave" ? "mascot-wave" : undefined} style={{ transformOrigin: `${SHOULDER_R[0]}px ${SHOULDER_R[1]}px` }}>
            <line x1={SHOULDER_R[0]} y1={SHOULDER_R[1]} x2={hR[0]} y2={hR[1]} />
            <circle cx={hR[0]} cy={hR[1]} r="9" fill="#F2EEE6" stroke="none" />
          </g>
        </g>
        {pose === "play" && (
          <g>
            <rect x="62" y="160" width="76" height="28" rx="14" fill="#1F1D1A" stroke="#3A3631" strokeWidth="2" />
            <path d="M85 174h12M91 168v12" stroke="#9AA3C7" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="109" cy="170" r="3.5" fill="#FF4D6D" /><circle cx="117" cy="177" r="3.5" fill={t.glow} />
          </g>
        )}
        <circle cx={hL[0]} cy={hL[1]} r="9" fill="#F2EEE6" />
        {pose === "play" && <circle cx={hR[0]} cy={hR[1]} r="9" fill="#F2EEE6" />}

        {/* Head */}
        <rect x="40" y="34" width="120" height="94" rx="42" fill={`url(#${id}-head)`} />
        <rect x="54" y="54" width="92" height="56" rx="26" fill="#151412" />
        <rect x="60" y="58" width="40" height="8" rx="4" fill="#fff" opacity=".08" />

        {/* Face */}
        <g stroke={t.glow} fill={t.glow} strokeLinecap="round" strokeWidth="5">
          {happy && <>
            <path d={`M73 ${eyeY + 4}q9 -12 18 0M109 ${eyeY + 4}q9 -12 18 0`} fill="none" />
            <path d="M92 97q8 7 16 0" fill="none" strokeWidth="4" />
          </>}
          {pose === "play" && <g className="mascot-blink" style={{ transformOrigin: `100px ${eyeY}px` }}>
            <rect x="76" y={eyeY - 9} width="12" height="18" rx="6" stroke="none" />
            <rect x="112" y={eyeY - 9} width="12" height="18" rx="6" stroke="none" />
          </g>}
          {pose === "lost" && <>
            <rect x={76 + look} y={eyeY - 9} width="12" height="18" rx="6" stroke="none" />
            <rect x={112 + look} y={eyeY - 6} width="12" height="13" rx="6" stroke="none" />
            <circle cx="104" cy="99" r="3.5" fill="none" strokeWidth="3" />
          </>}
          {pose === "oops" && <>
            <path d="M76 75l12 13M88 75 76 88M112 75l12 13M124 75l-12 13" fill="none" strokeWidth="4.5" />
            <path d="M92 101q8 -6 16 0" fill="none" strokeWidth="4" />
          </>}
          {pose === "sleep" && <>
            <path d={`M75 ${eyeY + 2}q7 6 14 0M111 ${eyeY + 2}q7 6 14 0`} fill="none" strokeWidth="4.5" />
          </>}
        </g>
        {happy && <><circle cx="66" cy="98" r="6" fill="#FF6B9A" opacity=".45" /><circle cx="134" cy="98" r="6" fill="#FF6B9A" opacity=".45" /></>}

        {/* Headset */}
        <path d="M36 84C36 8 164 8 164 84" fill="none" stroke="#2E2C29" strokeWidth="7" strokeLinecap="round" />
        <rect x="27" y="66" width="18" height="38" rx="9" fill={`url(#${id}-body)`} />
        <rect x="155" y="66" width="18" height="38" rx="9" fill={`url(#${id}-body)`} />
        <path d="M36 102q2 18 26 18" fill="none" stroke="#2E2C29" strokeWidth="4" strokeLinecap="round" />
        <circle cx="64" cy="120" r="4.5" fill={t.glow} />
      </g>

      {/* Mood props */}
      {pose === "cheer" && <Trophy x={hR[0] + 4} y={hR[1] - 8} />}
      {pose === "lost" && <g className="animate-float"><circle cx="170" cy="30" r="18" fill="#1F1D1A" stroke="#3A3631" strokeWidth="2" /><text x="170" y="38" textAnchor="middle" fontSize="22" fontWeight="800" fill={t.glow} fontFamily="var(--font-display), sans-serif">?</text></g>}
      {pose === "sleep" && <g fill="#9AA3C7" fontWeight="800" fontFamily="var(--font-display), sans-serif"><text x="150" y="40" fontSize="16" className="mascot-z">z</text><text x="164" y="24" fontSize="22" className="mascot-z [animation-delay:.6s]">Z</text></g>}
      {pose === "oops" && <path d="M166 44c6 9 9 14 9 18a9 9 0 0 1-18 0c0-4 3-9 9-18z" fill="#00D4FF" opacity=".85" />}
      {pose === "cheer" && <g fill="#FFB547"><Sparkle x={34} y={30} /><Sparkle x={172} y={64} s={0.7} /><Sparkle x={26} y={120} s={0.6} /></g>}
    </svg>
  );
}

function Trophy({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x - 14} ${y - 30})`} stroke="none">
      <path d="M4 3h20v8a10 10 0 0 1-20 0z" fill="#FFB547" />
      <path d="M4 6H0q0 8 6 9M24 6h4q0 8-6 9" fill="none" stroke="#FFB547" strokeWidth="2.5" />
      <rect x="11" y="20" width="6" height="6" fill="#E0962E" />
      <rect x="7" y="25" width="14" height="5" rx="2" fill="#E0962E" />
      <path d="M9 6h4v7" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

function Sparkle({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-12C1-4 4-1 12 0 4 1 1 4 0 12-1 4-4 1-12 0-4-1-1-4 0-12z" className="mascot-pulse" />;
}
