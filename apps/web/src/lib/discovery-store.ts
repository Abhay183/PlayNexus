"use client";
import { useSyncExternalStore } from "react";
import { detectDevice, parseAnswers, type Answers, type DeviceGuess } from "./discovery";

/** Last discovery answers, persisted in localStorage (falls back to memory when storage is blocked). */
const KEY = "pn:discover:v1";
const EMPTY: Answers = Object.freeze({}) as Answers;
const listeners = new Set<() => void>();
let memory: string | null = null;
let cacheRaw: string | null | undefined;
let cacheVal: Answers = EMPTY;

function readRaw(): string | null {
  try { return localStorage.getItem(KEY); } catch { return memory; }
}

function snapshot(): Answers {
  const raw = readRaw();
  if (raw !== cacheRaw) {
    cacheRaw = raw;
    try { cacheVal = raw ? parseAnswers(JSON.parse(raw)) : EMPTY; } catch { cacheVal = EMPTY; }
  }
  return cacheVal;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) cb(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(cb); window.removeEventListener("storage", onStorage); };
}

export function saveAnswers(a: Answers) {
  const raw = JSON.stringify(parseAnswers(a));
  try { localStorage.setItem(KEY, raw); } catch { memory = raw; }
  listeners.forEach((l) => l());
}

export function useDiscoveryAnswers(): [Answers, (a: Answers) => void] {
  const answers = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  return [answers, saveAnswers];
}

/** Device hints read once per page load (they don't change while the page is open). */
let deviceCache: DeviceGuess | null = null;
function deviceSnapshot(): DeviceGuess {
  if (!deviceCache) {
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    deviceCache = detectDevice({
      cores: nav.hardwareConcurrency,
      memoryGb: nav.deviceMemory,
      coarsePointer: window.matchMedia("(pointer: coarse)").matches,
      saveData: nav.connection?.saveData,
    });
  }
  return deviceCache;
}
const noop = () => () => {};

export function useDeviceGuess(): DeviceGuess | null {
  return useSyncExternalStore(noop, deviceSnapshot, () => null);
}
