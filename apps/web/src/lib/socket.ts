"use client";
import { io, type Socket } from "socket.io-client";
import { useEffect, useState } from "react";
import { api } from "./api";

/**
 * One shared Socket.IO connection per tab. Authenticates with a short-lived token
 * fetched from the API on every (re)connect, so the session cookie never leaves the web origin.
 */
let socket: Socket | null = null;

export function getSocket(): Socket {
  if (socket) return socket;
  const url = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4000";
  socket = io(url, {
    autoConnect: false,
    transports: ["websocket", "polling"],
    withCredentials: true,
    auth: (cb) => {
      api<{ token: string }>("/auth/socket-token", { method: "POST" })
        .then(({ token }) => cb({ token }))
        .catch(() => cb({}));
    },
  });
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

export type ConnState = "connecting" | "connected" | "disconnected" | "error";

/** Connects while mounted (if `enabled`) and reports connection state. */
export function useSocket(enabled: boolean) {
  const [state, setState] = useState<ConnState>(() => (socket?.connected ? "connected" : "connecting"));
  useEffect(() => {
    if (!enabled) return;
    const s = getSocket();
    const on = () => setState("connected");
    const off = () => setState("disconnected");
    const err = () => setState("error");
    s.on("connect", on);
    s.on("disconnect", off);
    s.on("connect_error", err);
    if (!s.connected) s.connect();
    return () => { s.off("connect", on); s.off("disconnect", off); s.off("connect_error", err); };
  }, [enabled]);
  return { socket: enabled ? getSocket() : null, state };
}

export function emitAck<T = unknown>(s: Socket, event: string, body?: unknown, timeoutMs = 8000): Promise<{ ok: boolean; error?: string; data?: T }> {
  return new Promise((resolve) => {
    s.timeout(timeoutMs).emit(event, body, (err: Error | null, res: { ok: boolean; error?: string; data?: T }) => {
      resolve(err ? { ok: false, error: "The server didn't respond. Check your connection." } : res);
    });
  });
}
