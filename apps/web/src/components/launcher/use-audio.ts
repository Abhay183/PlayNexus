"use client";
import { useSyncExternalStore } from "react";
import { audioSettings } from "@/games/engine/sound";

/** Reactive view of the shared audio settings (mute, master, music and effects levels). */
export function useAudioSettings() {
  return useSyncExternalStore(audioSettings.subscribe, audioSettings.get, audioSettings.getServer);
}
