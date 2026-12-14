"use client";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Check, Flag, Heart, Share2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useFavorite, useFavoriteSlugs } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, Field, Select, Textarea } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useViewer } from "./use-viewer";

export function FavoriteToggle({ slug }: { slug: string }) {
  const { me, loading } = useViewer();
  const { data: favs } = useFavoriteSlugs(!!me);
  const fav = useFavorite(slug);
  const router = useRouter();
  const on = favs?.has(slug) ?? false;
  return (
    <Button variant="secondary" size="lg" aria-pressed={on} loading={fav.isPending}
      onClick={() => { if (loading) return; if (me) fav.mutate(!on); else router.push(`/login?next=/games/${slug}`); }}>
      <Heart size={18} className={on ? "text-danger" : undefined} fill={on ? "currentColor" : "none"} aria-hidden />
      {on ? "Saved" : "Save"}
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
      {copied ? <Check size={18} aria-hidden /> : <Share2 size={18} aria-hidden />} {copied ? "Link copied" : "Share"}
    </Button>
  );
}

/**
 * "Report a problem" link + dialog, signed-in players only. Reads the viewer through useViewer so the first client
 * render matches the (signed-out) server HTML – reading useMe directly here caused a hydration error.
 */
export function ReportGame({ slug }: { slug: string }) {
  const { me } = useViewer();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("broken");
  const [details, setDetails] = useState("");
  const report = useMutation({
    mutationFn: () => api(`/games/${slug}/report`, { json: { reason, details: details.trim() || undefined } }),
    onSuccess: () => { setOpen(false); setDetails(""); toast.show("Report sent. A moderator will look at it.", { tone: "success" }); },
  });
  if (!me) return null;
  if (report.isSuccess && !open) return <p className="text-sm text-muted">Thanks, your report was sent.</p>;
  return (
    <>
      <button type="button" onClick={() => { report.reset(); setOpen(true); }}
        className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg pointer-coarse:min-h-11">
        <Flag size={14} aria-hidden /> Report a problem
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Report a problem" description="Tell us what's wrong with this game. Moderators read every report."
        footer={<>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" form="report-game" loading={report.isPending}>Send report</Button>
        </>}>
        <form id="report-game" className="space-y-4" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
          <Field label="What's the problem?" htmlFor="report-reason">
            <Select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full">
              <option value="broken">{"It's broken or won't load"}</option>
              <option value="inappropriate">Inappropriate content</option>
              <option value="copyright">Copyright concern</option>
              <option value="other">Something else</option>
            </Select>
          </Field>
          <Field label="Details (optional)" htmlFor="report-details" hint="Browser, device and what you were doing help us reproduce it.">
            <Textarea id="report-details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} />
          </Field>
          {report.error && <Alert>{report.error instanceof ApiError ? report.error.message : "Couldn't send the report. Try again."}</Alert>}
        </form>
      </Dialog>
    </>
  );
}
