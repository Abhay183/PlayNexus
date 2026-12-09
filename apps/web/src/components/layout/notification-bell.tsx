"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, MessageCircle } from "lucide-react";
import { api } from "@/lib/api";
import { useSocket } from "@/lib/socket";

const iconLink = "relative grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-fg";
const badge = (n: number) => n > 0 && (
  <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{n > 99 ? "99+" : n}</span>
);

/**
 * Keeps one authenticated socket open while signed in, so presence is accurate and
 * server pushes (notifications, messages) refresh the counts immediately. Polling stays as a fallback.
 */
export function RealtimeBridge() {
  const qc = useQueryClient();
  const { socket } = useSocket(true);
  useEffect(() => {
    if (!socket) return;
    const onNotification = () => qc.invalidateQueries({ queryKey: ["notifications"] });
    // The open thread appends pushed messages itself; only the list and badge need refreshing.
    const onMessage = () => { qc.invalidateQueries({ queryKey: ["conversations", "list"] }); qc.invalidateQueries({ queryKey: ["conversations", "unread"] }); };
    socket.on("notification", onNotification);
    socket.on("message:new", onMessage);
    return () => { socket.off("notification", onNotification); socket.off("message:new", onMessage); };
  }, [socket, qc]);
  return null;
}

export function MessagesLink() {
  const { data } = useQuery({ queryKey: ["conversations", "unread"], queryFn: () => api<{ unread: number }>("/me/conversations/unread"), refetchInterval: 120_000 });
  const unread = data?.unread ?? 0;
  return (
    <Link href="/messages" className={iconLink} aria-label={unread ? `Messages, ${unread} unread` : "Messages"}>
      <MessageCircle size={19} />{badge(unread)}
    </Link>
  );
}

export function NotificationBell() {
  const { data } = useQuery({ queryKey: ["notifications", "unread"], queryFn: () => api<{ unread: number }>("/notifications/unread-count"), refetchInterval: 120_000 });
  const unread = data?.unread ?? 0;
  return (
    <Link href="/notifications" className={iconLink} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
      <Bell size={19} />{badge(unread)}
    </Link>
  );
}
