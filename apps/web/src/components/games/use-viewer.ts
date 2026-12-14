"use client";
import { useSyncExternalStore } from "react";
import { useMe } from "@/lib/hooks";

const noopSubscribe = () => () => {};

/** false during SSR and the hydration render, true afterwards. */
export function useMounted() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * The signed-in user, but only after hydration. Pages here are cached and rendered without a session, and the
 * header can load `me` before a later boundary hydrates – reading `useMe()` directly in that boundary makes the
 * first client render differ from the server HTML (hydration error). Until mounted this reports "loading".
 */
export function useViewer() {
  const mounted = useMounted();
  const q = useMe();
  return { me: mounted ? q.data ?? null : null, loading: !mounted || q.isLoading, mounted };
}
