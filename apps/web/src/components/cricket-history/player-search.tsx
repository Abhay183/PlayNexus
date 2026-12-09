"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";

/** Navigates to /cricket-history/players?q=… (the list page does the search server-side). */
export function PlayerSearch({ initial = "", sort }: { initial?: string; sort?: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  return (
    <form role="search" className="flex gap-2" onSubmit={(e) => {
      e.preventDefault();
      const p = new URLSearchParams();
      if (q.trim()) p.set("q", q.trim().slice(0, 60));
      if (sort) p.set("sort", sort);
      router.push(`/cricket-history/players${p.size ? `?${p}` : ""}`);
    }}>
      <label htmlFor="hist-player-q" className="sr-only">Search players by name</label>
      <Input id="hist-player-q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} placeholder="Search players, e.g. Kohli" className="h-10" />
      <Button type="submit" size="md"><Search size={16} aria-hidden /> Search</Button>
    </form>
  );
}
