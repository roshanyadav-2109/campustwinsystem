"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Menu } from "@/lib/nav";
import { whereIs } from "@/lib/nav-match";
import { Icon } from "@/components/icons";

// The pages of the area you are in, as tabs above the page. Rare pages are under More. A Settings page shows the way back instead.
export function AreaTabs({ menu }: { menu: Menu }) {
  const path = usePathname();
  const here = whereIs(menu, path);
  if (!here) return null;
  const { area, page } = here;
  if (area.settings) {
    if (page.href === area.pages[0].href) return null;
    return (
      <nav aria-label="Settings" className="mb-4 flex flex-wrap items-center gap-1.5 text-[13.5px] print:hidden">
        <Link href={area.pages[0].href} className="text-cx-muted hover:text-cx-text hover:underline">Settings</Link>
        <Icon name="chevron-right" size={14} className="text-cx-muted" />
        <span className="font-medium text-cx-text">{page.label}</span>
      </nav>
    );
  }
  if (area.pages.length < 2) return null;
  const tabs = area.pages.filter((p) => !p.more);
  const more = area.pages.filter((p) => p.more);
  const inMore = more.some((p) => p.href === page.href);
  const cls = (on: boolean) => `block shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-[14px] transition-colors ${on ? "border-cx-main font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`;
  return (
    <nav aria-label={area.label} className="mb-4 flex border-b border-cx-line print:hidden">
      <div className="-mb-px flex min-w-0 gap-x-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{tabs.map((p) => (
        <Link key={p.href} href={p.href} aria-current={p.href === page.href ? "page" : undefined} className={cls(p.href === page.href)}>{p.label}</Link>
      ))}</div>
      {more.length > 0 && (
        // the key closes the list again once another page is open
        <details key={path} className="relative -mb-px shrink-0">
          <summary className={`flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden ${cls(inMore)}`}>
            <span className="inline-flex items-center gap-1">{inMore ? page.label : "More"}<Icon name="chevron-down" size={14} /></span>
          </summary>
          <div className="absolute right-0 z-20 mt-1 w-60 overflow-hidden rounded-xl edge bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)] ">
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
