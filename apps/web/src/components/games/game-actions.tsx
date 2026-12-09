"use client";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Check, Flag, Heart, Share2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useFavorite, useFavoriteSlugs, useMe } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { Alert, Select, Textarea } from "@/components/ui/primitives";

export function FavoriteToggle({ slug }: { slug: string }) {
  const { data: me, isLoading: meLoading } = useMe();
  const { data: favs } = useFavoriteSlugs(!!me);
  const fav = useFavorite(slug);
  const router = useRouter();
  const on = favs?.has(slug) ?? false;
  return (
    <Button variant="secondary" size="lg" aria-pressed={on} loading={fav.isPending}
      onClick={() => { if (meLoading) return; if (me) fav.mutate(!on); else router.push(`/login?next=/games/${slug}`); }}>
      <Heart size={18} className={on ? "text-danger" : undefined} fill={on ? "currentColor" : "none"} />
      {on ? "Favorited" : "Favorite"}
    </Button>
  );
}

export function ShareButton({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button variant="secondary" size="lg" onClick={async () => {
      const url = window.location.href;
      try {
        if (navigator.share) await navigator.share({ title: `${title} on PlayNexus`, url });
        else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
      } catch { /* user cancelled */ }
    }}>
      {copied ? <Check size={18} /> : <Share2 size={18} />} {copied ? "Link copied" : "Share"}
    </Button>
  );
}

export function ReportGame({ slug }: { slug: string }) {
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("broken");
  const [details, setDetails] = useState("");
  const report = useMutation({ mutationFn: () => api(`/games/${slug}/report`, { json: { reason, details: details.trim() || undefined } }) });
  if (!me) return null;
  if (report.isSuccess) return <p className="text-sm text-success">Thanks – our moderators will review your report.</p>;
  return open ? (
    <form className="space-y-3 rounded-xl border border-line bg-card p-4" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
      <p className="font-semibold">Report a problem</p>
      <Select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
        <option value="broken">Game is broken / doesn&apos;t load</option>
        <option value="inappropriate">Inappropriate content</option>
        <option value="copyright">Copyright concern</option>
        <option value="other">Something else</option>
      </Select>
      <Textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} placeholder="Details (optional)" aria-label="Details" />
      {report.error && <Alert>{report.error instanceof ApiError ? report.error.message : "Couldn't send report"}</Alert>}
      <div className="flex gap-2"><Button type="submit" size="sm" loading={report.isPending}>Send report</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
    </form>
  ) : (
    <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"><Flag size={14} /> Report a problem</button>
  );
}
