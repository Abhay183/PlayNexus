"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/primitives";
import type { PlayersPage } from "@/lib/history-api";

/** Picks a player for one side of the comparison by searching the real player list. */
export function ComparePicker({ side, a, b, current }: { side: "a" | "b"; a?: string; b?: string; current?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<PlayersPage["items"]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(() => {
      api<PlayersPage>(`/history/players?${new URLSearchParams({ q: term.slice(0, 60), pageSize: "8" })}`)
        .then((r) => { setItems(r.items); setError(null); })
        .catch(() => setError("Search failed – try again."));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const choose = (id: string) => {
    const p = new URLSearchParams();
    const na = side === "a" ? id : a, nb = side === "b" ? id : b;
    if (na) p.set("a", na);
    if (nb) p.set("b", nb);
    setQ(""); setItems([]);
    router.push(`/cricket-history/players/compare?${p}`);
  };
  const id = `cmp-${side}`;
  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">{current ? `Change player ${side.toUpperCase()}` : `Choose player ${side.toUpperCase()}`}</label>
      <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} placeholder="Type at least 2 letters" className="h-10" autoComplete="off" />
      {error && <p className="mt-1 text-xs text-danger" role="alert">{error}</p>}
      {q.trim().length >= 2 && items.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-bg-2 py-1 shadow-xl">
          {items.map((p) => (
            <li key={p.playerId}>
              <button type="button" onClick={() => choose(p.playerId)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-white/5">
                <span className="truncate">{p.name}</span><span className="shrink-0 text-xs text-muted">{p.matches} m · {p.runs} r · {p.wickets} w</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
