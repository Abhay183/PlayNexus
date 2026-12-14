"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { MoreHorizontal, UserCheck, UserPlus } from "lucide-react";
import { api } from "@/lib/api";
import { Button, buttonClass, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { errorMessage } from "@/components/auth-forms";
import { useConfirm } from "@/components/social/confirm";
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
  const [reportError, setReportError] = useState<string | null>(null);
  const [confirmUi, confirm] = useConfirm();
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the "more" menu on outside click or Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [menu]);

  if (profile.isSelf) return <Link href="/settings" className={buttonClass("secondary", "md")}>Edit profile</Link>;
  const rel = profile.relationship;
  const u = profile.username;
  if (!rel) return <Link href={`/login?next=/u/${u}`} className={buttonClass("primary", "md")}>Log in to add as a friend</Link>;

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); if (done) setNotice(done); startRefresh(() => router.refresh()); return true; }
    catch (e) { setError(errorMessage(e)); return false; }
    finally { setBusy(false); }
  };
  const disabled = busy || refreshing;
  const message = () => run(async () => {
    const { id } = await api<{ id: string }>(`/users/${u}/conversation`, { method: "POST" });
    router.push(`/messages?c=${id}`);
  });
  const status = (
    <div aria-live="polite" className="w-full sm:max-w-sm">
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
    </div>
  );

  if (rel.blocked) {
    return (
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <Button variant="secondary" disabled={disabled} onClick={() => run(() => api(`/users/${u}/block`, { method: "DELETE" }), "Unblocked.")}>Unblock</Button>
        {status}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {confirmUi}
      <div className="flex flex-wrap gap-2">
        {rel.friend ? (
          <Button variant="secondary" disabled={disabled} onClick={async () => {
            if (await confirm({ title: `Remove ${profile.displayName}?`, body: <>You&apos;ll stop being friends with @{u}. They aren&apos;t told, and either of you can send a new request later.</>, confirmLabel: "Remove friend", danger: true }))
              void run(() => api(`/me/friends/${u}`, { method: "DELETE" }), "Removed from your friends.");
          }}>
            <UserCheck size={16} aria-hidden /> Friends
          </Button>
        ) : rel.incomingRequestId ? (
          <>
            <Button disabled={disabled} onClick={() => run(() => api(`/friend-requests/${rel.incomingRequestId}/accept`, { method: "POST" }), "You're now friends.")}>Accept request</Button>
            <Button variant="ghost" disabled={disabled} onClick={() => run(() => api(`/friend-requests/${rel.incomingRequestId}/decline`, { method: "POST" }))}>Decline</Button>
          </>
        ) : rel.outgoingRequestId ? (
          <Button variant="secondary" disabled={disabled} onClick={() => run(() => api(`/friend-requests/${rel.outgoingRequestId}`, { method: "DELETE" }), "Request cancelled.")}>Cancel request</Button>
        ) : (
          <Button disabled={disabled} onClick={() => run(() => api(`/users/${u}/friend-request`, { method: "POST" }), "Friend request sent.")}><UserPlus size={16} aria-hidden /> Add friend</Button>
        )}
        <Button variant="secondary" disabled={disabled} aria-pressed={rel.following}
          onClick={() => run(() => api(`/users/${u}/follow`, { method: rel.following ? "DELETE" : "POST" }))}>
          {rel.following ? "Following" : "Follow"}
        </Button>
        <Button variant="secondary" disabled={disabled} onClick={message}>Message</Button>
        <div className="relative" ref={menuRef}>
          <IconButton variant="secondary" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}><MoreHorizontal size={18} /></IconButton>
          {menu && (
            <div role="menu" className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-md border border-line-strong bg-bg-2 py-1 shadow-[var(--shadow-float)] max-sm:left-0 max-sm:right-auto">
              <button role="menuitem" type="button" className="flex min-h-11 w-full items-center px-3 text-left text-sm hover:bg-card-hover" onClick={() => { setMenu(false); setReportError(null); setReporting(true); }}>Report player</button>
              <button role="menuitem" type="button" className="flex min-h-11 w-full items-center px-3 text-left text-sm text-danger hover:bg-card-hover"
                onClick={async () => {
                  setMenu(false);
                  if (await confirm({ title: `Block @${u}?`, body: "This removes them as a friend, cancels requests and follows both ways, and stops messages. You can unblock them later.", confirmLabel: "Block player", danger: true }))
                    void run(() => api(`/users/${u}/block`, { method: "POST" }), "Player blocked.");
                }}>
                Block player
              </button>
            </div>
          )}
        </div>
      </div>
      {status}
      <Dialog open={reporting} onClose={() => setReporting(false)} title={`Report @${u}`}
        footer={<>
          <Button type="button" variant="ghost" onClick={() => setReporting(false)}>Cancel</Button>
          <Button type="submit" form="report-form" variant="danger" loading={busy}>Send report</Button>
        </>}>
        <form id="report-form" className="space-y-4" onSubmit={async (e) => {
          e.preventDefault(); setReportError(null);
          try {
            setBusy(true);
            await api(`/users/${u}/report`, { json: { reason, details: details.trim() || undefined } });
            setReporting(false); setDetails(""); setNotice("Thanks. A moderator will look at your report.");
          } catch (err) { setReportError(errorMessage(err)); } finally { setBusy(false); }
        }}>
          <p className="text-sm text-muted">Reports go to the moderators. @{u} isn&apos;t notified.</p>
          <div className="space-y-1.5">
            <label htmlFor="report-reason" className="block text-sm font-medium">Reason</label>
            <Select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="report-details" className="block text-sm font-medium">What happened <span className="font-normal text-muted">(optional)</span></label>
            <Textarea id="report-details" rows={4} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} aria-describedby="report-details-hint" />
            <p id="report-details-hint" className="text-xs text-muted">{details.length} of 1,000 characters.</p>
          </div>
          {reportError && <Alert>{reportError}</Alert>}
        </form>
      </Dialog>
    </div>
  );
}
