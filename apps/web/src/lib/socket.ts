"use client";
import { io, type Socket } from "socket.io-client";
import { useEffect, useState } from "react";
import { api } from "./api";

/**
 * One shared Socket.IO connection per tab. Authenticates with a short-lived token
 * fetched from the API on every (re)connect, so the session cookie never leaves the web origin.
 */
let socket: Socket | null = null;

/**
 * Realtime server URL. Production builds only use realtime when NEXT_PUBLIC_SOCKET_URL is set (it must point at
 * an always-on API host – serverless hosts can't keep WebSocket connections). Without it, realtime is simply off:
 * pages fall back to polling and nothing tries to reach localhost.
 */
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || (process.env.NODE_ENV === "production" ? null : "http://localhost:4000");
export const realtimeAvailable = SOCKET_URL !== null;

export function getSocket(): Socket | null {
  if (!SOCKET_URL) return null;
  if (socket) return socket;
  socket = io(SOCKET_URL, {
    autoConnect: false,
    transports: ["websocket", "polling"],
    withCredentials: true,
    // Give up after a few tries with back-off instead of retrying forever (each failed try logs a console error).
    reconnectionAttempts: 6,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 30_000,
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

export type ConnState = "connecting" | "connected" | "disconnected" | "error" | "unavailable";

/** Connects while mounted (if `enabled`) and reports connection state ("unavailable" when realtime is off). */
export function useSocket(enabled: boolean) {
  const [state, setState] = useState<ConnState>(() => (!realtimeAvailable ? "unavailable" : socket?.connected ? "connected" : "connecting"));
  useEffect(() => {
    if (!enabled) return;
    const s = getSocket();
    if (!s) return;
    const on = () => setState("connected");
    const off = () => setState("disconnected");
    const err = () => setState("error");
    const gaveUp = () => setState("error");
    s.on("connect", on);
    s.on("disconnect", off);
    s.on("connect_error", err);
    s.io.on("reconnect_failed", gaveUp);
    if (!s.connected) s.connect();
    return () => { s.off("connect", on); s.off("disconnect", off); s.off("connect_error", err); s.io.off("reconnect_failed", gaveUp); };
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
