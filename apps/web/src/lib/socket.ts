"use client";
import { io, type Socket } from "socket.io-client";
import { useCallback, useEffect, useState } from "react";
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
const SOCKET_URL = resolveSocketUrl(process.env.NEXT_PUBLIC_SOCKET_URL);

/**
 * A production build pointed at localhost (NEXT_PUBLIC_SOCKET_URL copied from a local .env) would make every visitor's
 * browser dial its own machine. Treat that as "realtime not configured" unless the page itself is served from localhost.
 */
function resolveSocketUrl(configured: string | undefined): string | null {
  const url = (configured?.trim() || (process.env.NODE_ENV === "production" ? "" : "http://localhost:4000")).replace(/\/+$/, "") || null;
  if (!url || process.env.NODE_ENV !== "production") return url;
  const local = (h: string) => h === "localhost" || h === "127.0.0.1" || h === "[::1]";
  try {
    if (local(new URL(url).hostname) && !(typeof window !== "undefined" && local(window.location.hostname))) {
      if (typeof window !== "undefined") console.error(`NEXT_PUBLIC_SOCKET_URL points at ${url}; set it to the public URL of the always-on API and redeploy.`);
      return null;
    }
  } catch {
    return null;
  }
  return url;
}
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

const CONNECT_TIMEOUT_MS = 15_000;

/**
 * Connects while mounted (if `enabled`) and reports connection state ("unavailable" when realtime is off).
 * A connection that hasn't come up within 15 s is reported as "error" instead of spinning on "connecting" forever,
 * and `retry()` starts a fresh attempt (e.g. from a "Try again" button).
 */
export function useSocket(enabled: boolean) {
  const [state, setState] = useState<ConnState>(() => (!realtimeAvailable ? "unavailable" : socket?.connected ? "connected" : "connecting"));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const s = getSocket();
    if (!s) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (!s.connected) setState("error"); }, CONNECT_TIMEOUT_MS); };
    const on = () => { clearTimeout(timer); setState("connected"); };
    const off = (reason: string) => {
      // The server (or our own disconnect) ended the session: socket.io won't reconnect by itself.
      if (reason === "io server disconnect") { setState("error"); return; }
      setState("disconnected");
      arm();
    };
    const err = () => setState("error");
    s.on("connect", on);
    s.on("disconnect", off);
    s.on("connect_error", err);
    s.io.on("reconnect_failed", err);
    if (!s.connected) { arm(); s.connect(); }
    return () => { clearTimeout(timer); s.off("connect", on); s.off("disconnect", off); s.off("connect_error", err); s.io.off("reconnect_failed", err); };
  }, [enabled, attempt]);
  const retry = useCallback(() => {
    const s = getSocket();
    if (!s) return;
    s.disconnect();
    setState("connecting");
    setAttempt((n) => n + 1);
  }, []);
  return { socket: enabled ? getSocket() : null, state, retry };
}

export function emitAck<T = unknown>(s: Socket, event: string, body?: unknown, timeoutMs = 8000): Promise<{ ok: boolean; error?: string; data?: T }> {
  return new Promise((resolve) => {
    s.timeout(timeoutMs).emit(event, body, (err: Error | null, res: { ok: boolean; error?: string; data?: T }) => {
      resolve(err ? { ok: false, error: "The server didn't respond. Check your connection." } : res);
    });
  });
}
