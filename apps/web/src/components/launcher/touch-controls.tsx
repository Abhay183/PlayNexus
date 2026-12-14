"use client";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Circle } from "lucide-react";
import type { GameClientMeta } from "@/games/types";
import { useEffectivePreferences } from "@/lib/preferences-hooks";
import { cn } from "@/lib/format";

/** On-screen controls for touch devices. Sizes are in px so the text-size preference doesn't also inflate them. They dispatch synthetic key events that games already handle. */
function send(type: "keydown" | "keyup", key: string) {
  window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
}

function Pad({ k, label, children, className, large }: { k: string; label: string; children: React.ReactNode; className?: string; large: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn("grid touch-none select-none place-items-center rounded-md border border-line-strong bg-[#161616]/80 text-fg active:border-accent active:bg-accent active:text-accent-ink", large && "[&_svg]:h-7 [&_svg]:w-7", className ?? (large ? "h-[76px] w-[76px]" : "h-[56px] w-[56px]"))}
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); send("keydown", k); }}
      onPointerUp={() => send("keyup", k)}
      onPointerCancel={() => send("keyup", k)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

export function TouchControls({ mode }: { mode: GameClientMeta["touchControls"] }) {
  if (mode === "none") return null;
  const dpad = mode.startsWith("dpad");
  const action = mode.endsWith("+action");
  return <Controls dpad={dpad} action={action} />;
}

/** Split out so the hook runs only when controls are shown. "Larger touch controls" lives on /preferences. */
function Controls({ dpad, action }: { dpad: boolean; action: boolean }) {
  const large = useEffectivePreferences().largeTouch;
  return (
    <div data-touch-controls={large ? "large" : "normal"} className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex items-end justify-between px-3 [@media(orientation:landscape)_and_(max-height:500px)]:px-5">
      <div className="pointer-events-auto">
        {dpad ? (
          <div className={cn("grid grid-cols-3 grid-rows-3", large ? "gap-1.5" : "gap-1")}>
            <span /><Pad large={large} k="ArrowUp" label="Up"><ArrowUp /></Pad><span />
            <Pad large={large} k="ArrowLeft" label="Left"><ArrowLeft /></Pad><span /><Pad large={large} k="ArrowRight" label="Right"><ArrowRight /></Pad>
            <span /><Pad large={large} k="ArrowDown" label="Down"><ArrowDown /></Pad><span />
          </div>
        ) : (
          <div className="flex gap-2">
            <Pad large={large} k="ArrowLeft" label="Left"><ArrowLeft /></Pad>
            <Pad large={large} k="ArrowRight" label="Right"><ArrowRight /></Pad>
          </div>
        )}
      </div>
      {action && (
        <div className="pointer-events-auto">
          <Pad large={large} k=" " label="Action" className={large ? "h-[88px] w-[88px] !rounded-full" : "h-[64px] w-[64px] !rounded-full"}><Circle /></Pad>
        </div>
      )}
    </div>
  );
}
