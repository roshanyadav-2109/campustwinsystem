"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Dots } from "@/components/auth/dots";
import { opsUrl, safeOpsPath } from "@/lib/ops-link";

const WAIT = 2000;

/** The whole screen goes white and blurred for 2 seconds, then Operations opens in a new tab (owner, 29 Dec 2026). */
function Redirecting({ href, onDone }: { href: string; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => {
    const t = setTimeout(() => {
      const tab = window.open(href, "_blank");
      if (!tab) { window.location.assign(href); return; } // the browser allows no new tab: go there in this one
      tab.opener = null;
      done.current();
    }, WAIT);
    return () => clearTimeout(t);
  }, [href]);
  return createPortal(<div className="ct go-ops" role="status"><p>Redirecting you to Campus Operations<Dots /></p></div>, document.body);
}

/** In the shell: a press on a link to Operations stays on the page it was pressed on. pages: CampusTwin pages that only lead there. */
export function OperationsGate({ slug, pages }: { slug: string | null; pages: Record<string, string> }) {
  const [href, setHref] = useState<string | null>(null);
  const close = useCallback(() => setHref(null), []);
  useEffect(() => {
    const press = (e: MouseEvent) => {
      if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      const to = a.pathname === "/dashboard/operations" ? safeOpsPath(new URLSearchParams(a.search).get("to")) : a.search ? undefined : pages[a.pathname];
      if (!to) return;
      e.preventDefault(); // Next's own link then leaves it alone
      setHref(opsUrl(to, slug));
    };
    window.addEventListener("click", press, true);
    // coming back with the browser's Back button must not find the screen still covered
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setHref(null); };
    window.addEventListener("pageshow", shown);
    return () => { window.removeEventListener("click", press, true); window.removeEventListener("pageshow", shown); };
  }, [slug, pages]);
  return href ? <Redirecting href={href} onDone={close} /> : null;
}

/** For an address that leads to Operations (an old bookmark, a page that moved): the same, then the home page. */
export function GoingToOperations({ href }: { href: string }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 0); return () => clearTimeout(t); }, []);
  const home = useCallback(() => router.replace("/dashboard"), [router]);
  return ready ? <Redirecting href={href} onDone={home} /> : null;
}
