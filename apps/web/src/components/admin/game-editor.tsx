"use client";
import Image from "next/image";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageUp, RotateCcw, X } from "lucide-react";
import { api } from "@/lib/api";
import { errorText } from "@/lib/admin";
import { cn } from "@/lib/format";
import { Alert, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { Button, IconButton } from "@/components/ui/button";

export interface AdminGame {
  id: string; slug: string; title: string; shortDescription: string; description: string; instructions: string;
  status: "DRAFT" | "ACTIVE" | "INACTIVE"; featured: boolean; difficulty: "EASY" | "NORMAL" | "HARD"; accentColor: string;
  thumbnailUrl: string; moduleKey: string; multiplayer: boolean; playCount: number; ratingSum: number; ratingCount: number;
  maxScore: number | null; maxScorePerSecond: number; minSessionSec: number; rejectedSessions: number;
  categories: { primary: boolean; category: { slug: string; name: string } }[];
}

interface Category { slug: string; name: string }

const primaryFirst = (g: AdminGame) => [...g.categories].sort((a, b) => Number(b.primary) - Number(a.primary)).map((c) => c.category.slug);

export function GameEditor({ game, onClose }: { game: AdminGame; onClose: () => void }) {
  const qc = useQueryClient();
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories"), staleTime: 300_000 });
  const [form, setForm] = useState({
    title: game.title, shortDescription: game.shortDescription, description: game.description, instructions: game.instructions,
    status: game.status, featured: game.featured, difficulty: game.difficulty, accentColor: game.accentColor,
    maxScorePerSecond: String(game.maxScorePerSecond), maxScore: game.maxScore === null ? "" : String(game.maxScore), minSessionSec: String(game.minSessionSec),
  });
  const [categories, setCategories] = useState<string[]>(primaryFirst(game));
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "games"] });

  const save = useMutation({
    mutationFn: () => {
      const rate = Number(form.maxScorePerSecond), minSec = Number(form.minSessionSec);
      const max = form.maxScore.trim() === "" ? null : Number(form.maxScore);
      if (!Number.isFinite(rate) || rate < 0.1) throw new Error("Max score per second must be at least 0.1");
      if (!Number.isInteger(minSec) || minSec < 1 || minSec > 3600) throw new Error("Minimum session must be 1–3600 seconds");
      if (max !== null && (!Number.isInteger(max) || max < 1)) throw new Error("Max score must be a positive whole number, or empty for no cap");
      if (!categories.length) throw new Error("Pick at least one category");
      return api(`/admin/games/${game.id}`, {
        method: "PATCH",
        json: { ...form, maxScorePerSecond: rate, minSessionSec: minSec, maxScore: max, categorySlugs: categories },
      });
    },
    onSuccess: () => { setMsg({ tone: "success", text: "Saved." }); refresh(); },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });
  const upload = useMutation({
    mutationFn: (f: File) => { const fd = new FormData(); fd.append("file", f); return api(`/admin/games/${game.id}/thumbnail`, { method: "POST", body: fd }); },
    onSuccess: () => { setMsg({ tone: "success", text: "Thumbnail updated." }); refresh(); },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });
  const reset = useMutation({
    mutationFn: () => api(`/admin/games/${game.id}/thumbnail`, { method: "DELETE" }),
    onSuccess: () => { setMsg({ tone: "success", text: "Thumbnail reset to the built-in artwork." }); refresh(); },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });

  const toggleCat = (slug: string) =>
    setCategories((c) => (c.includes(slug) ? c.filter((s) => s !== slug) : c.length >= 6 ? c : [...c, slug]));
  const makePrimary = (slug: string) => setCategories((c) => [slug, ...c.filter((s) => s !== slug)]);
  const fid = (k: string) => `g-${game.id}-${k}`;

  return (
    <section aria-labelledby={fid("h")} className="rounded-md border border-line-strong bg-bg-2 p-4 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 id={fid("h")} className="font-display text-2xl font-semibold leading-tight">Edit {game.title}</h2>
          <p className="mt-1 break-words text-xs text-muted">Module <code>{game.moduleKey}</code> · slug <code>{game.slug}</code>. Both are set in code and can&apos;t be changed here.</p>
        </div>
        <IconButton aria-label="Close editor" onClick={onClose} className="-mr-2 -mt-1"><X size={18} /></IconButton>
      </div>
      <form className="grid gap-4 lg:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
        <Field label="Title" htmlFor={fid("title")}><Input id={fid("title")} required minLength={2} maxLength={80} value={form.title} onChange={(e) => set("title", e.target.value)} /></Field>
        <Field label="Short description" htmlFor={fid("short")} hint={`${form.shortDescription.length}/160`}><Input id={fid("short")} required minLength={10} maxLength={160} value={form.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} /></Field>
        <Field label="Description" htmlFor={fid("desc")}><Textarea id={fid("desc")} required minLength={10} maxLength={5000} rows={5} value={form.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <Field label="Instructions" htmlFor={fid("instr")}><Textarea id={fid("instr")} required minLength={10} maxLength={5000} rows={5} value={form.instructions} onChange={(e) => set("instructions", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:col-span-2">
          <Field label="Status" htmlFor={fid("status")} hint="Only active games are public.">
            <Select id={fid("status")} value={form.status} onChange={(e) => set("status", e.target.value as typeof form.status)}>
              <option value="ACTIVE">Active</option><option value="DRAFT">Draft</option><option value="INACTIVE">Inactive</option>
            </Select>
          </Field>
          <Field label="Difficulty" htmlFor={fid("diff")}>
            <Select id={fid("diff")} value={form.difficulty} onChange={(e) => set("difficulty", e.target.value as typeof form.difficulty)}>
              <option value="EASY">Easy</option><option value="NORMAL">Normal</option><option value="HARD">Hard</option>
            </Select>
          </Field>
          <Field label="Accent colour" htmlFor={fid("accent")}>
            <div className="flex gap-2"><input type="color" aria-label="Pick accent colour" value={form.accentColor} onChange={(e) => set("accentColor", e.target.value)} className="h-11 w-11 shrink-0 cursor-pointer rounded border border-line-strong bg-transparent" />
              <Input id={fid("accent")} pattern="#[0-9a-fA-F]{6}" value={form.accentColor} onChange={(e) => set("accentColor", e.target.value)} /></div>
          </Field>
          <Checkbox id={fid("featured")} className="self-end pb-2.5" label="Featured on the home page" checked={form.featured} onChange={(e) => set("featured", e.target.checked)} />
        </div>
        <fieldset className="rounded-md border border-line p-4 lg:col-span-2">
          <legend className="px-1 text-sm font-semibold">Anti-cheat limits</legend>
          <p className="mb-3 text-xs text-muted">The server rejects a run if it is shorter than the minimum, above the cap, or faster than the rate × duration (+50 grace points).</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Max score per second" htmlFor={fid("rate")}><Input id={fid("rate")} type="number" step="0.1" min={0.1} max={100000} required value={form.maxScorePerSecond} onChange={(e) => set("maxScorePerSecond", e.target.value)} /></Field>
            <Field label="Max score (empty = no cap)" htmlFor={fid("max")}><Input id={fid("max")} type="number" min={1} value={form.maxScore} onChange={(e) => set("maxScore", e.target.value)} /></Field>
            <Field label="Minimum session (s)" htmlFor={fid("min")}><Input id={fid("min")} type="number" min={1} max={3600} required value={form.minSessionSec} onChange={(e) => set("minSessionSec", e.target.value)} /></Field>
          </div>
        </fieldset>
        <fieldset className="rounded-md border border-line p-4 lg:col-span-2">
          <legend className="px-1 text-sm font-semibold">Categories <span className="font-normal tabular-nums text-muted">{categories.length} of 6</span></legend>
          <p className="mb-3 text-xs text-muted">The first one is the primary category. Select ★ on a chosen category to make it primary.</p>
          {cats.isLoading ? <p className="text-sm text-muted">Loading categories…</p> : (
            <div className="flex flex-wrap gap-2">
              {(cats.data ?? []).map((c) => {
                const on = categories.includes(c.slug), primary = categories[0] === c.slug;
                return (
                  <span key={c.slug} className={cn("inline-flex items-stretch overflow-hidden rounded border text-sm", on ? "border-accent bg-accent-soft text-fg" : "border-line-strong text-muted")}>
                    <button type="button" aria-pressed={on} onClick={() => toggleCat(c.slug)} className="min-h-9 px-3 hover:text-fg pointer-coarse:min-h-11">{c.name}</button>
                    {on && <button type="button" aria-label={primary ? `${c.name} is primary` : `Make ${c.name} primary`} onClick={() => makePrimary(c.slug)} className={cn("border-l border-accent/40 px-2.5", primary ? "text-accent" : "text-muted hover:text-fg")}>★</button>}
                  </span>
                );
              })}
            </div>
          )}
        </fieldset>
        <div className="flex flex-wrap items-center gap-4 rounded-md border border-line p-4 lg:col-span-2">
          <Image src={game.thumbnailUrl} alt={`${game.title} thumbnail`} width={160} height={100} unoptimized className="h-[100px] w-40 rounded object-cover" />
          <div className="space-y-2">
            <p className="text-sm font-medium">Thumbnail</p>
            <p className="text-xs text-muted">PNG, JPEG or WebP, 512 KB at most. Stored in the database.</p>
            <div className="flex gap-2">
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; if (f.size > 512 * 1024) { setMsg({ tone: "danger", text: "That image is larger than 512 KB." }); return; } setMsg(null); upload.mutate(f); }} />
              <Button type="button" size="sm" variant="secondary" disabled={upload.isPending} onClick={() => file.current?.click()}><ImageUp size={14} aria-hidden /> {upload.isPending ? "Uploading…" : "Upload new"}</Button>
              <Button type="button" size="sm" variant="ghost" disabled={reset.isPending || game.thumbnailUrl === `/games/${game.moduleKey}/thumb.svg`} onClick={() => { setMsg(null); reset.mutate(); }}><RotateCcw size={14} aria-hidden /> Use built-in art</Button>
            </div>
          </div>
        </div>
        {msg && <div className="lg:col-span-2"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
        <div className="flex justify-end gap-2 lg:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
          <Button type="submit" loading={save.isPending}>{save.isPending ? "Saving…" : "Save changes"}</Button>
        </div>
      </form>
    </section>
  );
}
