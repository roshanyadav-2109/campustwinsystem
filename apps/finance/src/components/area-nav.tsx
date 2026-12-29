"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import type { MenuArea, MenuTab } from "@/lib/nav";

// Pages without a line of their own that belong to one.
const BELONGS: [string, string][] = [["/statements", "/parties"]];
const TABS_SHOWN = 7;

const under = (path: string, t: MenuTab) => path === t.href || (!t.exact && path.startsWith(t.href + "/"));
function longest<T extends MenuTab>(path: string, tabs: T[]): T | undefined {
  return tabs.filter((t) => under(path, t)).sort((a, b) => b.href.length - a.href.length)[0];
}
// The area and the page a path belongs to: the page with the longest address wins (/fees/reports is Reports, not Fees).
export function findArea(path: string, areas: MenuArea[]) {
  const alias = BELONGS.find(([p]) => path.startsWith(p + "/"));
  const at = alias ? alias[1] : path;
  let best: { area: MenuArea; tab: MenuTab } | null = null;
  for (const area of areas) {
    const tab = longest(at, area.tabs);
    if (tab && (!best || tab.href.length > best.tab.href.length)) best = { area, tab };
  }
  return best;
}

// The pages of the open area. Settings pages and areas inside an area (Scholarships, Fixed assets) say where they stand.
export function AreaTabs({ areas, skip }: { areas: MenuArea[]; skip?: string }) {
  const path = usePathname();
  const at = findArea(path, areas);
  if (!at) return null;
  const { area, tab } = at;
  if (area.id === "settings") return <Crumb href="/settings" from="Settings" label={tab.label} />;
  const sub = area.sub?.find((s) => under(path, { href: s.href, label: s.label }));
  if (sub) return <><Crumb href={area.href} from={area.label} label={sub.label} /><Tabs key={path} tabs={sub.tabs} on={longest(path, sub.tabs)?.href} /></>;
  if (area.id === skip || area.tabs.length < 2) return null;
  return <Tabs key={path} tabs={area.tabs} on={tab.href} />;
}

function Crumb({ href, from, label }: { href: string; from: string; label: string }) {
  return (
    <p className="mb-4 flex items-center gap-1.5 text-[13.5px]">
      <Link href={href} className="text-cx-muted hover:text-cx-text hover:underline">{from}</Link>
      <Icon name="chevron-right" size={14} className="shrink-0 text-cx-faint" />
      <span className="font-medium text-cx-text">{label}</span>
    </p>
  );
}

function Tabs({ tabs, on }: { tabs: MenuTab[]; on?: string }) {
  // one page over the limit is shown, not hidden behind "More"
  const cut = tabs.length > TABS_SHOWN + 1 ? TABS_SHOWN : tabs.length;
  const more = tabs.slice(cut);
  const hidden = more.find((t) => t.href === on);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", away);
    addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", esc); };
  }, [open]);
  const cls = (sel: boolean) => `shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-[14px] transition-colors ${sel ? "border-cx-main font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`;
  return (
    <nav aria-label="Pages" className="mb-4 flex border-b border-cx-line print:hidden">
      <div className="-mb-px flex min-w-0 gap-x-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.slice(0, cut).map((t) => <Link key={t.href} href={t.href} aria-current={t.href === on ? "page" : undefined} className={cls(t.href === on)}>{t.label}</Link>)}
      </div>
      {more.length > 0 && (
        <div ref={box} className="relative -mb-px shrink-0">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`flex items-center gap-1 ${cls(!!hidden)}`}>
            {hidden?.label ?? "More"}<Icon name="chevron-down" size={14} />
          </button>
          {open && (
            <div className="absolute right-0 top-full z-10 mt-1 w-60 edge rounded-xl bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
              {more.map((t) => (
                <Link key={t.href} href={t.href} onClick={() => setOpen(false)} aria-current={t.href === on ? "page" : undefined}
                  className={`block rounded-md px-3 py-2 text-[13.5px] hover:bg-cx-hover ${t.href === on ? "font-medium text-cx-text" : "text-cx-text-2"}`}>{t.label}</Link>
              ))}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
