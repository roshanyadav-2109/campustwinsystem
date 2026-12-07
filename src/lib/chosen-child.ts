"use client";
import { useSyncExternalStore } from "react";

// A parent's chosen child, kept in this browser so it follows them from page to page:
// the menu, the phone bar and the home links add ?child=<id> to the pages that read it.
// The pages themselves check the child is this parent's (and fall back to the first one).
export const CHILD_KEY = "ct-guardian-child";
const EVENT = "ct-child";

/** Pages that open on one child when the link says ?child=<id>. */
export const CHILD_PAGES = [
  "/dashboard/attendance", "/dashboard/fees", "/dashboard/homework", "/dashboard/schedule", "/dashboard/progress",
  "/dashboard/reports", "/dashboard/health", "/dashboard/transport", "/dashboard/portfolio", "/dashboard/hostel", "/dashboard/scholarships", "/dashboard/library",
];

function read(): number | null {
  try { const n = Number(localStorage.getItem(CHILD_KEY)); return Number.isInteger(n) && n > 0 ? n : null; } catch { return null; }
}
export function setChosenChild(id: number) {
  try { localStorage.setItem(CHILD_KEY, String(id)); } catch { /* storage unavailable */ }
  // the server sees it too, for pages opened without ?child= (src/lib/chosen-child-server.ts)
  document.cookie = `ct-child=${id}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener("storage", cb); };
}
/** The chosen child's id (null before the browser has loaded, or when none is chosen). */
export function useChosenChild(): number | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
/** href with ?child=<id> when the page reads it and it has no child yet. */
export function withChild(href: string, child: number | null): string {
  if (!child) return href;
  const [path, query = ""] = href.split("?");
  if (!CHILD_PAGES.includes(path) || /(^|&)child=/.test(query)) return href;
  return `${path}?${query ? `${query}&` : ""}child=${child}`;
}
