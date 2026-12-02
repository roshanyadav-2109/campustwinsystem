"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type MobileItem = { href: string; icon: IconName; label: string; group: string; exact?: boolean };

// Phones only: one bar under the product bar with the page you are on and a Menu button. The menu opens as a grouped
// list of large rows (the same groups as the desktop sidebar), instead of a long sideways strip of every page.
export function MobileNav({ items, groups }: { items: MobileItem[]; groups: string[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [open]);
  const on = (e: MobileItem) => (e.exact ? path === e.href : path === e.href || path.startsWith(e.href + "/"));
  const here = [...items].sort((a, b) => b.href.length - a.href.length).find(on);
  const row = (e: MobileItem) => (
    <Link key={e.href} href={e.href} onClick={() => setOpen(false)} aria-current={on(e) ? "page" : undefined}
      className={`flex min-h-11 items-center gap-3 rounded-md px-3 text-[15px] ${on(e) ? "bg-cx-sel font-medium text-cx-text" : "text-cx-text-2 active:bg-cx-hover"}`}>
      <Icon name={e.icon} size={18} className="shrink-0" /><span className="truncate">{e.label}</span>
    </Link>
  );
  return (
    <div className="sticky top-12 z-20 lg:hidden">
      <div className="flex h-11 items-center gap-2 border-b border-cx-line bg-cx-side px-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu"
          className="flex h-9 items-center gap-2 rounded-md px-2.5 text-[14px] font-medium text-cx-text active:bg-cx-hover">
          <Icon name={open ? "close" : "menu"} size={18} /> Menu
        </button>
        {here && <span className="flex min-w-0 items-center gap-1.5 text-[14px] text-cx-text-2"><Icon name="chevron-right" size={14} className="shrink-0 text-cx-faint" /><span className="truncate">{here.label}</span></span>}
      </div>
      {open && (
        <>
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 top-[5.75rem] z-0 bg-black/20" />
          <nav id="mobile-menu" className="absolute inset-x-0 top-11 z-10 max-h-[calc(100dvh-5.75rem)] overflow-y-auto border-b border-cx-line bg-cx-card px-2 pb-4 pt-2 shadow-[0_12px_24px_rgba(0,0,0,0.12)]">
            {items.filter((e) => !e.group).map(row)}
            {groups.map((g) => {
              const list = items.filter((e) => e.group === g);
              if (!list.length) return null;
              return (
                <div key={g} className="pt-3">
                  <p className="px-3 pb-1 text-[12.5px] text-cx-muted">{g}</p>
                  <div className="grid grid-cols-2 gap-x-1">{list.map(row)}</div>
                </div>
              );
            })}
          </nav>
        </>
      )}
    </div>
  );
}
