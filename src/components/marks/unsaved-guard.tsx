"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

// Stops typed work being lost by accident. While `dirty`:
//  - closing or reloading the tab asks first (the browser's own question);
//  - a link anywhere on the page (menu, tabs, "Go to today") waits;
//  - a filter that changes the address (section, date, exam) waits;
// and a bar at the bottom asks "Leave without saving?" with Stay / Leave.
// Nothing here changes what is saved; it only asks before throwing work away.
// Wraps the app router's push and replace (one shared object) so a pending move can wait; returns the undo.
function holdRouter(router: unknown, gate: (go: () => void) => void) {
  const r = router as { push: (h: string, o?: unknown) => void; replace: (h: string, o?: unknown) => void };
  const push = r.push, replace = r.replace;
  r.push = (h, o) => gate(() => push.call(r, h, o));
  r.replace = (h, o) => gate(() => replace.call(r, h, o));
  return () => { r.push = push; r.replace = replace; };
}

export function UnsavedGuard({ dirty, what = "changes" }: { dirty: boolean; what?: string }) {
  const router = useRouter();
  const [ask, setAsk] = useState<null | (() => void)>(null);
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    // links: caught before Next's own link handler and the top progress bar see the click
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.closest("[data-unsaved-bar]")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page (a #part)
      e.preventDefault();
      e.stopPropagation();
      const href = url.pathname + url.search + url.hash;
      setAsk(() => () => router.push(href));
    };
    // filters move with router.push / replace: hold them until the teacher decides
    const restore = holdRouter(router, (go) => { if (dirtyRef.current) setAsk(() => go); else go(); });
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
      restore();
    };
  }, [dirty, router]);

  if (!ask || !dirty) return null;
  return (
    <div data-unsaved-bar role="alertdialog" aria-label="Unsaved changes"
      className="fixed inset-x-3 bottom-4 z-50 mx-auto max-lg:[main[data-phonebar]_&]:bottom-[calc(64px+env(safe-area-inset-bottom))] flex max-w-xl flex-wrap items-center gap-2 rounded-md border border-watch/40 bg-surface px-4 py-3 shadow-[var(--shadow-card)]">
      <span className="min-w-0 flex-1 text-[13px] font-medium text-ink-900">Your {what} are not saved. Leave without saving?</span>
      <Button size="sm" variant="subtle" autoFocus onClick={() => setAsk(null)}>Stay</Button>
      <Button size="sm" variant="danger" onClick={() => { const go = ask; dirtyRef.current = false; setAsk(null); go(); }}>Leave without saving</Button>
    </div>
  );
}
