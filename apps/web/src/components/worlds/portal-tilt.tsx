"use client";
import { useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Sets --px/--py (-1..1) from the mouse position so WorldArt layers can drift (parallax).
 * Mouse only; skipped entirely under prefers-reduced-motion.
 */
export function PortalTilt({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (x: number, y: number) => {
    ref.current?.style.setProperty("--px", x.toFixed(3));
    ref.current?.style.setProperty("--py", y.toFixed(3));
  };
  return (
    <div
      ref={ref}
      className={className}
      style={style}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const r = e.currentTarget.getBoundingClientRect();
        set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
      }}
      onPointerLeave={() => set(0, 0)}
    >
      {children}
    </div>
  );
}
