"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Say that a page is on its way when it is opened by code and not by a link (filters). */
export const startWaiting = () => window.dispatchEvent(new Event("adm-wait"));

// Three moving dots the moment a page is opened, until the next page is on screen, so a press never looks dead (owner, 29 Dec 2026).
// Hears every link in one place. The screen underneath stays usable, so another page can be picked meanwhile.
export function Waiting() {
  const at = `${usePathname()}?${useSearchParams()}`;
  const [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    let end: ReturnType<typeof setTimeout> | undefined;
    const start = () => { setFrom(at); clearTimeout(end); end = setTimeout(() => setFrom(null), 20000); };
    const press = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin || /\.\w+$|^\/(api|auth)\//.test(a.pathname)) return;
      if (a.pathname === location.pathname && a.search === location.search) return;
      start();
    };
    document.addEventListener("click", press, true); window.addEventListener("adm-wait", start);
    return () => { clearTimeout(end); document.removeEventListener("click", press, true); window.removeEventListener("adm-wait", start); };
  }, [at]);
  if (from !== at) return null;
  return (
    <div role="status" aria-label="Loading" className="adm-wait">
      <span aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}
