"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";

export type RailItem = { href: string; icon: IconName; label: string; exact?: boolean };
export type RailGroup = { label: string; icon: IconName; items: RailItem[] };

const isOn = (path: string, i: RailItem) => (i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`));
/** The one page that is open: the longest address that fits (so /leads/new does not also light up /leads). */
export const openHref = (path: string, groups: RailGroup[]) => groups.flatMap((g) => g.items).filter((i) => isOn(path, i)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

export function Pages({ g, open, done }: { g: RailGroup; open?: string; done: () => void }) {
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

// The blue side of the frame, as in CampusTwin: a mark and its name for each part of the work, the person at the foot. The pages of a part open beside it
// in a bubble whose corner points at the mark it came from (owner, 28 Dec 2026).
export function Rail({ groups, foot }: { groups: RailGroup[]; foot: React.ReactNode }) {
  const path = usePathname(), open = openHref(path, groups);
  const [show, setShow] = useState<string | null>(null), [low, setLow] = useState(false);
  const box = useRef<HTMLElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!show) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShow(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setShow(null); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [show]);
  const up_ = (el: Element, l: string) => { setLow(el.getBoundingClientRect().top > window.innerHeight * 0.45); setShow(l); };
  const enter = (e: React.PointerEvent, l: string) => { if (e.pointerType !== "mouse") return; const el = e.currentTarget; clearTimeout(wait.current); wait.current = setTimeout(() => up_(el, l), show ? 0 : 90); };
  const leave = (e: React.PointerEvent) => { if (e.pointerType !== "mouse") return; clearTimeout(wait.current); wait.current = setTimeout(() => setShow(null), 180); };
  const mark = (on: boolean) => `relative flex h-[54px] w-[76px] flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium leading-none tracking-[-0.01em] text-white outline-white transition-colors [@media(max-height:700px)]:h-[46px] ${on ? "bg-white/20" : "hover:bg-white/12"}`;
  return (
    <nav ref={box} aria-label="Menu" onPointerLeave={leave} className="frame-blue fixed inset-y-0 left-0 z-40 hidden w-[84px] flex-col items-center gap-1 pb-3 lg:flex">
      <Link href="/home" aria-label="Eternity Admissions, home" className="mb-1.5 flex h-14 w-full shrink-0 items-center justify-center"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-[#0f5cae]"><Icon name="cap-fill" size={22} /></span></Link>
      {groups.map((g) => {
        const here = g.items.some((i) => i.href === open);
        if (g.items.length === 1) return <Link key={g.label} href={g.items[0].href} aria-label={g.label} onPointerEnter={() => setShow(null)} aria-current={here ? "page" : undefined} className={mark(here)}><Icon name={g.icon} size={22} />{g.label}</Link>;
        const up = show === g.label;
        return (
          <div key={g.label} className="relative" onPointerEnter={(e) => enter(e, g.label)}>
            <button type="button" aria-label={g.label} aria-expanded={up} onClick={(e) => { clearTimeout(wait.current); up_(e.currentTarget, g.label); }} className={mark(here || up)}><Icon name={g.icon} size={22} />{g.label}</button>
            {up && (
              <div className={`absolute left-[70px] pl-4 ${low ? "bottom-0" : "top-0"}`}>
                <span aria-hidden="true" className={`absolute left-[9px] z-10 h-3.5 w-3.5 rotate-45 border-b border-l border-cx-edge bg-white ${low ? "bottom-[20px]" : "top-[20px]"}`} />
                <div className="edge max-h-[70dvh] w-[232px] overflow-y-auto rounded-xl bg-white p-2 shadow-[0_8px_28px_rgb(20_40_90/0.12)]">
                  <p className="px-3 pb-1.5 pt-1 text-[14px] font-semibold text-cx-text">{g.label}</p>
                  <Pages g={g} open={open} done={() => setShow(null)} />
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div className="mt-auto pt-2">{foot}</div>
    </nav>
  );
}
