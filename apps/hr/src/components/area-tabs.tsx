"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import type { Menu } from "@/lib/nav";
import { whereIs } from "@/lib/nav-match";
import { Icon } from "@/components/icons";

// The pages of the area you are in, as tabs above the page. Rare pages are under More. Settings has its own page of pictures, so no tabs.
// They stand in the coloured band, never on the white page (owner, 30 Dec 2026).
export function AreaTabs({ menu }: { menu: Menu }) {
  const path = usePathname();
  // on a narrow screen the open tab is brought into sight
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { const r = row.current, t = r?.querySelector<HTMLElement>("[aria-current=page]"); if (r && t) r.scrollLeft += t.getBoundingClientRect().left - r.getBoundingClientRect().left - (r.clientWidth - t.offsetWidth) / 2; }, [path]);
  const here = whereIs(menu, path);
  if (!here) return null;
  const { area, page } = here;
  if (area.settings || area.pages.length < 2) return null;
  const tabs = area.pages.filter((p) => !p.more);
  const more = area.pages.filter((p) => p.more);
  const inMore = more.some((p) => p.href === page.href);
  const cls = (on: boolean) => `flex h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-[14px] text-white transition-colors ${on ? "bg-white/20 font-medium" : "hover:bg-white/10"}`;
  return (
    <nav aria-label={area.label} className="flex px-1.5 pb-2 sm:px-3 lg:pl-24 print:hidden">
      <div ref={row} className="flex min-w-0 gap-x-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tabs.map((p) => (
        <Link key={p.href} href={p.href} aria-current={p.href === page.href ? "page" : undefined} className={cls(p.href === page.href)}>{p.label}</Link>
      ))}</div>
      {more.length > 0 && (
        // the key closes the list again once another page is open
        <details key={path} className="relative shrink-0">
          <summary className={`flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden ${cls(inMore)}`}>
            <span className="inline-flex items-center gap-1">{inMore ? page.label : "More"}<Icon name="chevron-down" size={14} /></span>
          </summary>
          <div className="absolute right-0 z-20 mt-1 w-60 overflow-hidden rounded-xl edge bg-white p-1.5 text-cx-text shadow-[0_12px_32px_rgba(0,0,0,0.12)] ">
            {more.map((p) => (
              <Link key={p.href} href={p.href} aria-current={p.href === page.href ? "page" : undefined}
                className={`block rounded-md px-3 py-2 text-[13.5px] hover:bg-cx-hover ${p.href === page.href ? "font-medium text-cx-text" : "text-cx-text-2"}`}>{p.label}</Link>
            ))}
          </div>
        </details>
      )}
    </nav>
  );
}
