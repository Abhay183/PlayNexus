"use client";
import { useEffect, useRef, useState } from "react";

/**
 * A pausable countdown tied to a key (a new key restarts it). Returns the seconds left (null without a key) and
 * calls `onExpire` once when it reaches zero. While `running` is false it holds (pause), keeping the time left.
 */
export function useCountdown(key: string | null, totalMs: number, running: boolean, onExpire: () => void): number | null {
  const [s, setS] = useState<{ key: string | null; ms: number }>({ key: null, ms: totalMs });
  const rem = useRef<{ key: string | null; ms: number; fired: boolean }>({ key: null, ms: totalMs, fired: false });
  const cb = useRef(onExpire);
  useEffect(() => { cb.current = onExpire; });
  useEffect(() => {
    if (!key || !running) return;
    if (rem.current.key !== key) rem.current = { key, ms: totalMs, fired: false };
    if (rem.current.fired) return;
    const start = performance.now();
    const base = rem.current.ms;
    const tick = () => {
      const ms = Math.max(0, base - (performance.now() - start));
      rem.current = { key, ms, fired: rem.current.fired };
      setS({ key, ms });
      if (ms <= 0 && !rem.current.fired) {
        rem.current.fired = true;
        window.clearInterval(id);
        cb.current();
      }
    };
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [key, running, totalMs]);
  if (!key) return null;
  return s.key === key ? s.ms / 1000 : totalMs / 1000;
}
