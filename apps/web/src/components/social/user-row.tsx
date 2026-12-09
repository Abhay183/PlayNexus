import Link from "next/link";
import type { ReactNode } from "react";
import { timeAgo } from "@/lib/format";
import { Avatar } from "@/components/ui/primitives";
import type { UserCard } from "./types";

export function PresenceDot({ online }: { online: boolean | null }) {
  if (online === null) return null;
  return <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card ${online ? "bg-success" : "bg-muted/50"}`} aria-hidden />;
}

export function presenceText(u: UserCard) {
  if (u.online === null) return null;
  if (u.online) return "Online";
  return u.lastSeenAt ? `Seen ${timeAgo(u.lastSeenAt)}` : "Offline";
}

export function UserRow({ user, meta, actions }: { user: UserCard; meta?: ReactNode; actions?: ReactNode }) {
  const presence = presenceText(user);
  return (
    <div className="flex flex-wrap items-center gap-3 p-3">
      <Link href={`/u/${user.username}`} className="relative shrink-0"><Avatar src={user.avatarUrl} name={user.username} size={42} /><PresenceDot online={user.online} /></Link>
      <div className="min-w-0 flex-1">
        <Link href={`/u/${user.username}`} className="block truncate font-medium hover:text-violet-soft">{user.displayName}</Link>
        <p className="truncate text-xs text-muted">@{user.username} · Lv {user.level}{presence ? ` · ${presence}` : ""}{meta ? <> · {meta}</> : null}</p>
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </div>
  );
}
