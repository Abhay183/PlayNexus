import Link from "next/link";
import type { ReactNode } from "react";
import { cn, timeAgo } from "@/lib/format";
import { Avatar } from "@/components/ui/primitives";
import type { UserCard } from "./types";

export function PresenceDot({ online, className }: { online: boolean | null; className?: string }) {
  if (online === null) return null;
  return <span className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-bg", online ? "bg-success" : "bg-subtle", className)} aria-hidden />;
}

export function presenceText(u: UserCard) {
  if (u.online === null) return null;
  if (u.online) return "Online";
  return u.lastSeenAt ? `Seen ${timeAgo(u.lastSeenAt)}` : "Offline";
}

/** One player in a list: avatar, name, handle + level + presence, and actions on the right (below on narrow phones). */
export function UserRow({ user, meta, actions }: { user: UserCard; meta?: ReactNode; actions?: ReactNode }) {
  const presence = presenceText(user);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <Link href={`/u/${user.username}`} className="relative shrink-0 rounded-full" tabIndex={-1} aria-hidden>
        <Avatar src={user.avatarUrl} name={user.username} size={40} /><PresenceDot online={user.online} />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/u/${user.username}`} className="block truncate font-medium hover:text-accent">{user.displayName}</Link>
        <p className="truncate text-xs text-muted">
          @{user.username} · level {user.level}
          {presence ? <> · <span className={user.online ? "text-success" : undefined}>{presence}</span></> : null}
          {meta ? <> · {meta}</> : null}
        </p>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2 max-[420px]:w-full max-[420px]:pl-[52px]">{actions}</div>}
    </div>
  );
}
