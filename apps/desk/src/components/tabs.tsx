"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";

export type Tab = { href: string; label: string; exact?: boolean; n?: number; bad?: boolean };

// Page tabs. The menu picks the area, the tabs pick the page. Rare pages go in `more`: lists of links behind one word.
// `current`: the address of the open tab when the tabs differ only by what follows the "?" (the request views).
export function Tabs({ items, more = [], current }: { items: Tab[]; more?: Tab[][]; current?: string }) {
  const path = usePathname();
  const box = useRef<HTMLDetailsElement>(null);
  const isOn = (t: Tab) => (current !== undefined ? t.href === current : path === t.href || (!t.exact && path.startsWith(t.href + "/")));
  const lists = more.filter((l) => l.length);
  const picked = lists.flat().find(isOn);
  const at = current ?? path;
  // closes after a choice and on a click elsewhere
  useEffect(() => {
    if (box.current) box.current.open = false;
    const out = (e: PointerEvent) => { if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false; };
    document.addEventListener("pointerdown", out);
    return () => document.removeEventListener("pointerdown", out);
  }, [at]);
  const cls = (on: boolean) => `-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13.5px] transition-colors ${on ? "border-cx-desk font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`;
  const count = (t: Tab) => (t.n ? <span className={`tabular-nums text-[12.5px] ${t.bad ? "font-medium text-cx-bad" : "text-cx-muted"}`}>{t.n}</span> : null);
  return (
    <div className="mb-4 flex border-b border-cx-line print:hidden">
      <nav className="flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Sections">
        {items.map((t) => <Link key={t.href} href={t.href} aria-current={isOn(t) ? "page" : undefined} className={cls(isOn(t))}>{t.label}{count(t)}</Link>)}
      </nav>
      {lists.length > 0 && (
        <details ref={box} className="relative shrink-0">
          <summary className={`${cls(!!picked)} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>{picked?.label ?? "More"}<Icon name="chevron-down" size={14} /></summary>
          <div className="absolute right-0 z-20 mt-1 w-56 rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)] sm:left-0 sm:right-auto">
            {lists.map((l, i) => (
              <ul key={i} className={i ? "mt-1 border-t border-cx-line pt-1" : ""}>
                {l.map((t) => <li key={t.href}><Link href={t.href} aria-current={isOn(t) ? "page" : undefined} className={`flex items-center justify-between gap-3 px-3 py-2 text-[13.5px] hover:bg-[#f3f4f6] ${isOn(t) ? "font-medium text-cx-desk" : "text-cx-text-2"}`}>{t.label}{count(t)}</Link></li>)}
              </ul>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
