"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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

// Which fee pages depend on the edition of the books is only known to the fee layout, which says so here; until then they are left out.
let feeTabs: MenuTab[] | null | undefined;
const heard = new Set<() => void>();
const hear = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export function FeeTabs({ tabs }: { tabs: MenuTab[] | null }) {
  useEffect(() => { feeTabs = tabs; heard.forEach((f) => f()); }, [tabs]);
  return null;
}

// The pages of the open area, in the coloured band and never on the white page (owner, 30 Dec 2026). Settings has its own page of pictures.
export function AreaTabs({ areas }: { areas: MenuArea[] }) {
  const path = usePathname(), known = useSyncExternalStore(hear, () => feeTabs, () => undefined);
  const at = findArea(path, areas);
  if (!at || at.area.id === "settings") return null;
  const { area, tab } = at;
  const sub = area.sub?.find((s) => under(path, { href: s.href, label: s.label }));
  if (sub) return <Tabs key={path} tabs={sub.tabs} on={longest(path, sub.tabs)?.href} />;
  const tabs = area.id !== "fees" ? area.tabs : known === undefined ? area.tabs.filter((t) => !t.ed) : known ?? [];
  if (tabs.length < 2) return null;
  return <Tabs key={path} tabs={tabs} on={tab.href} />;
}

function Tabs({ tabs, on }: { tabs: MenuTab[]; on?: string }) {
  // one page over the limit is shown, not hidden behind "More"
  const cut = tabs.length > TABS_SHOWN + 1 ? TABS_SHOWN : tabs.length;
  const more = tabs.slice(cut);
  const hidden = more.find((t) => t.href === on);
  const [open, setOpen] = useState(false);
  // on a narrow screen the open tab is brought into sight
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => { const r = row.current, t = r?.querySelector<HTMLElement>("[aria-current=page]"); if (r && t) r.scrollLeft += t.getBoundingClientRect().left - r.getBoundingClientRect().left - (r.clientWidth - t.offsetWidth) / 2; }, [on, tabs]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", away);
    addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", esc); };
  }, [open]);
  const cls = (sel: boolean) => `flex h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-[14px] text-white transition-colors ${sel ? "bg-white/20 font-medium" : "hover:bg-white/10"}`;
  return (
    <nav aria-label="Pages" className="flex px-1.5 pb-2 sm:px-3 lg:pl-24 print:hidden">
      <div ref={row} className="flex min-w-0 gap-x-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.slice(0, cut).map((t) => <Link key={t.href} href={t.href} aria-current={t.href === on ? "page" : undefined} className={cls(t.href === on)}>{t.label}</Link>)}
      </div>
      {more.length > 0 && (
        <div ref={box} className="relative shrink-0">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`gap-1 ${cls(!!hidden)}`}>
            {hidden?.label ?? "More"}<Icon name="chevron-down" size={14} />
          </button>
          {open && (
            <div className="absolute right-0 top-full z-10 mt-1 w-60 edge rounded-xl bg-white p-1.5 text-cx-text shadow-[0_12px_32px_rgba(0,0,0,0.12)]">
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
