"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { Menu } from "@/lib/nav";
import { keepChoice, whereIs } from "@/lib/nav-match";
import { Icon } from "@/components/icons";

// The pages of the area you are in, as tabs above the page. Rare pages are under More. A Settings page shows the way back instead.
export function AreaTabs({ menu }: { menu: Menu }) {
  const path = usePathname();
  const query = useSearchParams();
  const here = whereIs(menu, path);
  if (!here) return null;
  const { area, page } = here;
  if (area.settings) {
    if (page.href === area.pages[0].href) return null;
    return (
      <nav aria-label="Settings" className="flex flex-wrap items-center gap-1.5 px-4 pt-5 text-[13.5px] sm:px-8 print:hidden">
        <Link href={area.pages[0].href} className="font-medium text-cx-link hover:underline">Settings</Link>
        <Icon name="chevron-right" size={14} className="text-cx-muted" />
        <span className="font-medium text-cx-text">{page.label}</span>
      </nav>
    );
  }
  if (area.pages.length < 2) return null;
  const tabs = area.pages.filter((p) => !p.more);
  const more = area.pages.filter((p) => p.more);
  const inMore = more.some((p) => p.href === page.href);
  const cls = (on: boolean) => `-mb-px block shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13.5px] transition-colors ${on ? "border-cx-accent font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`;
  return (
    <nav aria-label={area.label} className="flex flex-wrap gap-x-1 border-b border-cx-line px-2 pt-2 sm:px-6 print:hidden">
      {tabs.map((p) => (
        <Link key={p.href} href={keepChoice(path, p.href, query)} aria-current={p.href === page.href ? "page" : undefined} className={cls(p.href === page.href)}>{p.label}</Link>
      ))}
      {more.length > 0 && (
        // the key closes the list again once another page is open
        <details key={path} className="relative">
          <summary className={`flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden ${cls(inMore)}`}>
            <span className="inline-flex items-center gap-1">{inMore ? page.label : "More"}<Icon name="chevron-down" size={14} /></span>
          </summary>
          <div className="absolute right-0 z-20 mt-1 w-60 overflow-hidden rounded-[10px] border border-cx-line bg-white py-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)] sm:left-0 sm:right-auto">
            {more.map((p) => (
              <Link key={p.href} href={keepChoice(path, p.href, query)} aria-current={p.href === page.href ? "page" : undefined}
                className={`block px-3.5 py-2 text-[13.5px] hover:bg-cx-raised ${p.href === page.href ? "font-medium text-cx-text" : "text-cx-text-2"}`}>{p.label}</Link>
            ))}
          </div>
        </details>
      )}
    </nav>
  );
}
