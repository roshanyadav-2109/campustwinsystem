"use client";
// Page background trial (owner, 16 Dec 2026): pick the content area's background on this browser and compare live.
// The choice sits on <html data-ct-bg> (set before paint by the script in src/app/layout.tsx) and src/ui/ct-bg.css
// does the rest. Temporary: remove this, the script and the unused modes once the owner has picked one.
import { useSyncExternalStore } from "react";
import { BG_DEFAULT, BG_KEY, BG_MODES, type BgMode } from "@/lib/bg-mode";

const LABEL: Record<BgMode, string> = { white: "White", cool: "Light grey", current: "Current" };
const isMode = (v: string | null): v is BgMode => (BG_MODES as readonly string[]).includes(v ?? "");

const onStorage = (e: StorageEvent) => { if (e.key === BG_KEY && isMode(e.newValue)) document.documentElement.setAttribute("data-ct-bg", e.newValue); };
const sub = (cb: () => void) => {
  const fromOtherTab = (e: StorageEvent) => { onStorage(e); cb(); };
  window.addEventListener("ct-bg", cb); window.addEventListener("storage", fromOtherTab);
  return () => { window.removeEventListener("ct-bg", cb); window.removeEventListener("storage", fromOtherTab); };
};
const now = (): BgMode => { const v = document.documentElement.getAttribute("data-ct-bg"); return isMode(v) ? v : BG_DEFAULT; };

function pick(m: BgMode) {
  document.documentElement.setAttribute("data-ct-bg", m);
  try { localStorage.setItem(BG_KEY, m); } catch { /* storage off: the choice lasts until the next full load */ }
  window.dispatchEvent(new Event("ct-bg"));
}

export function BgSwitch({ className = "" }: { className?: string }) {
  const mode = useSyncExternalStore(sub, now, () => BG_DEFAULT);
  return (
    // spans, not divs: it also sits inside the profile card's text <span>
    <span className={`block ${className}`}>
      <span className="mb-1.5 block text-[12px] font-medium text-[var(--ct-muted)]">Page background</span>
      <span className="ct-seg" role="group" aria-label="Page background">
        {BG_MODES.map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => pick(m)}>{LABEL[m]}</button>
        ))}
      </span>
    </span>
  );
}
