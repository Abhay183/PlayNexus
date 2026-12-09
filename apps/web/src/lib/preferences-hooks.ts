"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { preferences, readSignals, SERVER_EFFECTIVE, type DeviceSignals } from "./preferences";

/** Raw saved preferences (auto values unresolved). */
export function usePreferences() {
  return useSyncExternalStore(preferences.subscribe, preferences.get, preferences.getServer);
}

/** Effective preferences (auto resolved). Server render gets neutral defaults. */
export function useEffectivePreferences() {
  return useSyncExternalStore(preferences.subscribe, preferences.effective, () => SERVER_EFFECTIVE);
}

/** Device signals, read once after mount (null on the server / first render). */
export function useDeviceSignals(): DeviceSignals | null {
  const [s, setS] = useState<DeviceSignals | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only read after hydration
  useEffect(() => setS(readSignals()), []);
  return s;
}
