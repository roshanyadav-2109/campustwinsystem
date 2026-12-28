"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";

export type RailItem = { href: string; icon: IconName; label: string; exact?: boolean };
export type RailGroup = { label: string; icon: IconName; items: RailItem[] };

const isOn = (path: string, i: RailItem) => (i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`));
/** The one page that is open: the longest address that fits (so /leads/new does not also light up /leads). */
const openHref = (path: string, groups: RailGroup[]) => groups.flatMap((g) => g.items).filter((i) => isOn(path, i)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

function Pages({ g, open, done }: { g: RailGroup; open?: string; done: () => void }) {
  return (
    <ul className="space-y-0.5">
      {g.items.map((i) => (
        <li key={i.href}>
          <Link href={i.href} onClick={done} aria-current={open === i.href ? "page" : undefined} className={`flex h-9 items-center rounded-md px-3 text-[13.5px] transition-colors ${open === i.href ? "bg-cx-sel font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-hover hover:text-cx-text"}`}>{i.label}</Link>
        </li>
      ))}
    </ul>
  );
}

// The slim blue rail: one mark for each part of the work; its pages open beside it on hover, click or keyboard.
export function Rail({ groups }: { groups: RailGroup[] }) {
  const path = usePathname(), open = openHref(path, groups);
  const [show, setShow] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!show) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShow(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setShow(null); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [show]);
  const enter = (e: React.PointerEvent, l: string | null) => { if (e.pointerType !== "mouse") return; clearTimeout(wait.current); if (l) wait.current = setTimeout(() => setShow(l), show ? 0 : 90); };
  const leave = (e: React.PointerEvent) => { if (e.pointerType !== "mouse") return; clearTimeout(wait.current); wait.current = setTimeout(() => setShow(null), 180); };
  const mark = (on: boolean) => `flex h-10 w-10 items-center justify-center rounded-[9px] text-white outline-white transition-colors ${on ? "bg-white/25" : "hover:bg-white/15"}`;
  return (
    <nav ref={box} aria-label="Menu" onPointerLeave={leave} className="fixed bottom-0 left-0 top-14 z-30 hidden w-[60px] flex-col items-center gap-2 bg-cx-rail pt-4 lg:flex">
      {groups.map((g) => {
        const here = g.items.some((i) => i.href === open);
        if (g.items.length === 1) return <Link key={g.label} href={g.items[0].href} aria-label={g.label} title={g.label} onPointerEnter={() => setShow(null)} aria-current={here ? "page" : undefined} className={mark(here)}><Icon name={g.icon} size={21} /></Link>;
        const up = show === g.label;
        return (
          <div key={g.label} className="relative" onPointerEnter={(e) => enter(e, g.label)}>
            <button type="button" aria-label={g.label} aria-expanded={up} onClick={() => { clearTimeout(wait.current); setShow(g.label); }} className={mark(here || up)}><Icon name={g.icon} size={21} /></button>
            {up && (
              <div className="absolute left-[50px] top-0 pl-3">
                <div className="edge max-h-[70dvh] w-[232px] overflow-y-auto rounded-xl bg-white p-2">
                  <p className="px-3 pb-1.5 pt-1 text-[14px] font-semibold text-cx-text">{g.label}</p>
                  <Pages g={g} open={open} done={() => setShow(null)} />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** The same menu on a phone: a full page of it, opened from the top bar. */
export function PhoneMenu({ groups }: { groups: RailGroup[] }) {
  const path = usePathname(), open = openHref(path, groups);
  const [up, setUp] = useState(false);
  useEffect(() => { document.body.style.overflow = up ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [up]);
  return (
    <div className="lg:hidden">
      <button type="button" aria-label={up ? "Close menu" : "Menu"} aria-expanded={up} onClick={() => setUp(!up)} className={`flex h-9 w-9 items-center justify-center rounded-lg ${up ? "bg-[#dc2626] text-white" : "text-cx-text"}`}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={up ? "M5 5l10 10M15 5L5 15" : "M3 5.5h14M3 10h14M3 14.5h14"} /></svg>
      </button>
      {up && (
        <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-y-auto bg-white/90 px-4 pb-10 pt-3 backdrop-blur-lg">
          {groups.map((g) => (
            <div key={g.label} className="pb-3">
              {g.items.length > 1 && <p className="px-3 pb-1 text-[14px] font-semibold text-cx-text">{g.label}</p>}
              <Pages g={g} open={open} done={() => setUp(false)} />
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}
