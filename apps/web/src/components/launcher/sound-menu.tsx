"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, SlidersHorizontal, Volume1, Volume2, VolumeX } from "lucide-react";
import { AudioMixer } from "@/components/preferences/audio-mixer";
import { cn } from "@/lib/format";
import { useAudioSettings } from "./use-audio";

export function SoundMenu({ className }: { className?: string }) {
  const s = useAudioSettings();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc, true); };
  }, [open]);

  const Icon = s.muted || s.volume === 0 ? VolumeX : s.volume < 0.5 ? Volume1 : Volume2;
  return (
    <div ref={ref} className={cn("relative", className)}>
      <button className="launcher-btn" data-tip={open ? undefined : "Sound (M)"} aria-label="Sound settings" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon size={18} />
      </button>
      {open && (
        <div role="dialog" aria-label="Sound settings" className="absolute right-0 top-full z-50 mt-2 w-64 animate-zoom rounded-2xl border border-white/10 bg-[#141a2c]/95 p-4 shadow-2xl backdrop-blur-xl">
          <AudioMixer compact />
          <p className="mt-3 text-[11px] leading-snug text-muted">All sounds are generated live in your browser. Press <b>M</b> to mute.</p>
          <Link href="/preferences" target="_blank" rel="noopener" className="mt-3 flex items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-violet-soft transition-colors hover:border-violet/50 hover:text-fg">
            <span className="flex items-center gap-1.5"><SlidersHorizontal size={13} /> More settings</span><ExternalLink size={12} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
          </Link>
        </div>
      )}
    </div>
  );
}
