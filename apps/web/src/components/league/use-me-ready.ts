"use client";
import { useSyncExternalStore } from "react";
import { useMe } from "@/lib/hooks";

const noop = () => () => {};
/** True only after hydration – avoids server/client mismatches when the session is cached client-side. */
export function useMounted() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/** `useMe()` plus a `pending` flag that stays true until hydration has finished. */
export function useMeReady() {
  const me = useMe();
  const mounted = useMounted();
  return { me: mounted ? me.data ?? null : null, pending: !mounted || me.isLoading };
}
