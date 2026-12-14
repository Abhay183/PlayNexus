"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import type { UserCard } from "@/components/social/types";

/** Lets a seated player send in-app invites to friends while the room waits for an opponent. */
export function InviteFriends({ code }: { code: string }) {
  const friends = useQuery({ queryKey: ["social", "friends"], queryFn: () => api<UserCard[]>("/me/friends") });
  const [sent, setSent] = useState<Record<string, "sending" | "sent" | string>>({});
  const invite = (username: string) => {
    setSent((s) => ({ ...s, [username]: "sending" }));
    api(`/multiplayer/rooms/${code}/invite`, { json: { username } })
      .then(() => setSent((s) => ({ ...s, [username]: "sent" })))
      .catch((e: Error) => setSent((s) => ({ ...s, [username]: e.message })));
  };
  if (friends.isLoading) return <p className="mt-4 text-xs text-muted">Loading friends…</p>;
  if (!friends.data?.length) return <p className="mt-4 text-xs text-muted">Add <Link href="/friends?tab=find" className="text-fg underline underline-offset-4 hover:text-accent">friends</Link> to invite them directly.</p>;
  return (
    <div className="mt-5 w-full text-left">
      <p className="mb-2 text-sm font-semibold">Invite a friend</p>
      <ul className="max-h-48 divide-y divide-line overflow-y-auto border-y border-line">
        {friends.data.slice(0, 20).map((f) => {
          const st = sent[f.username];
          return (
            <li key={f.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
              <span className="truncate">{f.online && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-success" aria-label="online" />}{f.displayName}</span>
              {st === "sent" ? <span className="text-xs text-success">Invited</span>
                : st && st !== "sending" ? <span className="truncate text-xs text-danger" title={st}>{st}</span>
                : <Button size="sm" variant="secondary" disabled={st === "sending"} onClick={() => invite(f.username)}>Invite</Button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
