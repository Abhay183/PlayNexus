"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Flag, MessageCircle, MoreHorizontal, Pencil, ShieldBan, UserCheck, UserMinus, UserPlus, X } from "lucide-react";
import { api } from "@/lib/api";
import { Button, buttonClass } from "@/components/ui/button";
import { Alert, Select, Textarea } from "@/components/ui/primitives";
import type { Profile } from "./page";

const REASONS: [string, string][] = [
  ["harassment", "Harassment or bullying"], ["cheating", "Cheating"], ["spam", "Spam"], ["inappropriate_name", "Inappropriate username"],
  ["inappropriate_avatar", "Inappropriate avatar"], ["impersonation", "Impersonation"], ["other", "Something else"],
];

export function ProfileActions({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("harassment");
  const [details, setDetails] = useState("");

  if (profile.isSelf) return <Link href="/settings" className={buttonClass("secondary", "md")}><Pencil size={16} /> Edit profile</Link>;
  const rel = profile.relationship;
  const u = profile.username;
  if (!rel) return <Link href={`/login?next=/u/${u}`} className={buttonClass("primary", "md")}><UserPlus size={16} /> Log in to add friend</Link>;

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); if (done) setNotice(done); startRefresh(() => router.refresh()); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(false); }
  };
  const disabled = busy || refreshing;
  const message = () => run(async () => {
    const { id } = await api<{ id: string }>(`/users/${u}/conversation`, { method: "POST" });
    router.push(`/messages?c=${id}`);
  });

  if (rel.blocked) {
    return (
      <div className="flex flex-col items-end gap-2">
        <Button variant="secondary" disabled={disabled} onClick={() => run(() => api(`/users/${u}/block`, { method: "DELETE" }), "Unblocked.")}><ShieldBan size={16} /> Unblock</Button>
        {error && <Alert>{error}</Alert>}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        {rel.friend ? (
          <Button variant="secondary" disabled={disabled} title="Remove friend"
            onClick={() => { if (window.confirm(`Remove ${u} from your friends?`)) void run(() => api(`/me/friends/${u}`, { method: "DELETE" })); }}>
            <UserCheck size={16} /> Friends
          </Button>
        ) : rel.incomingRequestId ? (
          <>
            <Button disabled={disabled} onClick={() => run(() => api(`/friend-requests/${rel.incomingRequestId}/accept`, { method: "POST" }), "You're now friends.")}><Check size={16} /> Accept request</Button>
            <Button variant="ghost" disabled={disabled} onClick={() => run(() => api(`/friend-requests/${rel.incomingRequestId}/decline`, { method: "POST" }))}><X size={16} /> Decline</Button>
          </>
        ) : rel.outgoingRequestId ? (
          <Button variant="secondary" disabled={disabled} onClick={() => run(() => api(`/friend-requests/${rel.outgoingRequestId}`, { method: "DELETE" }))}><UserMinus size={16} /> Cancel request</Button>
        ) : (
          <Button disabled={disabled} onClick={() => run(() => api(`/users/${u}/friend-request`, { method: "POST" }), "Friend request sent.")}><UserPlus size={16} /> Add friend</Button>
        )}
        <Button variant="outline" disabled={disabled} aria-pressed={rel.following}
          onClick={() => run(() => api(`/users/${u}/follow`, { method: rel.following ? "DELETE" : "POST" }))}>
          {rel.following ? "Following" : "Follow"}
        </Button>
        <Button variant="secondary" disabled={disabled} onClick={message}><MessageCircle size={16} /> Message</Button>
        <div className="relative">
          <Button variant="ghost" size="icon" aria-label="More actions" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><MoreHorizontal size={18} /></Button>
          {menu && (
            <div role="menu" className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-xl border border-line bg-bg-2 py-1 shadow-xl">
              <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-white/5" onClick={() => { setMenu(false); setReporting(true); }}><Flag size={15} /> Report player</button>
              <button role="menuitem" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-danger hover:bg-white/5"
                onClick={() => { setMenu(false); if (window.confirm(`Block ${u}? This removes them as a friend, cancels requests and follows, and stops messages both ways.`)) void run(() => api(`/users/${u}/block`, { method: "POST" }), "Player blocked."); }}>
                <ShieldBan size={15} /> Block player
              </button>
            </div>
          )}
        </div>
      </div>
      {reporting && (
        <form className="w-full max-w-sm space-y-2 rounded-xl border border-line bg-bg-2 p-3"
          onSubmit={(e) => { e.preventDefault(); void run(() => api(`/users/${u}/report`, { json: { reason, details: details.trim() || undefined } }), "Thanks – our moderators will review your report.").then(() => setReporting(false)); }}>
          <label htmlFor="report-reason" className="block text-sm font-medium">Why are you reporting {u}?</label>
          <Select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          <label htmlFor="report-details" className="sr-only">Details</label>
          <Textarea id="report-details" rows={3} maxLength={1000} placeholder="Details (optional)" value={details} onChange={(e) => setDetails(e.target.value)} />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" size="sm" onClick={() => setReporting(false)}>Cancel</Button><Button type="submit" size="sm" disabled={disabled}>Send report</Button></div>
        </form>
      )}
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
    </div>
  );
}
