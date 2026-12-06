"use client";
import { useEffect, useState } from "react";
import { unstable_isUnrecognizedActionError as isStaleAction } from "next/navigation";

// A page opened before a deploy can submit an action the new server no longer knows ("Failed to find Server Action").
// Instead of the technical error, say so plainly and offer a reload. The page itself stays as it is, so typed text is not lost
// until the person chooses to reload.
export function StaleActionNotice() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const on = (e: PromiseRejectionEvent | ErrorEvent) => {
      const err = "reason" in e ? e.reason : e.error;
      if (isStaleAction(err)) { e.preventDefault(); setStale(true); }
    };
    window.addEventListener("unhandledrejection", on);
    window.addEventListener("error", on);
    return () => { window.removeEventListener("unhandledrejection", on); window.removeEventListener("error", on); };
  }, []);
  if (!stale) return null;
  return (
    <div role="alert" className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-sm border border-hair bg-white px-4 py-3 text-[14px] shadow-lg">
      <span className="text-ink-900">This page was updated. Please reload to continue.</span>
      <button type="button" onClick={() => window.location.reload()} className="rounded-sm bg-[#c8102e] px-3 py-1.5 font-medium text-white hover:bg-[#0B5A9E]">Reload</button>
    </div>
  );
}
