"use client";
import { useSyncExternalStore } from "react";

/** iPhone browsers offer no full screen for a page: a test there simply fills the tab. */
export const fullscreenOk = () => typeof document !== "undefined" && !!document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === "function";
/** Works only straight after a press. */
export async function enterFullscreen(): Promise<boolean> {
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" }); return true; } catch { return false; }
}
export async function leaveFullscreen(): Promise<void> {
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* already left */ }
}
const onChange = (f: () => void) => { document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); };
export const useInFullscreen = () => useSyncExternalStore(onChange, () => !!document.fullscreenElement, () => true);
