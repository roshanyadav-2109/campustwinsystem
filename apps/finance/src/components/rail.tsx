"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Pic } from "@/components/pic";
import { findArea } from "@/components/area-nav";
import { picOf } from "@/lib/pictures";
import type { MenuArea } from "@/lib/nav";

const pagesOf = (a: MenuArea) => (a.id === "settings" ? [] : a.tabs.filter((t) => !t.ed));

export function Pages({ a, at, done }: { a: MenuArea; at?: string; done: () => void }) {
  const list = pagesOf(a);
  return (
    <ul className={`grid gap-0.5 ${list.length > 7 ? "sm:grid-cols-2" : ""}`}>
      {(list.length ? list : [{ href: a.href, label: a.label }]).map((t) => (
        <li key={t.href}>
          <Link href={t.href} onClick={done} aria-current={at === t.href ? "page" : undefined} className={`flex h-11 items-center gap-3 rounded-md px-2.5 text-[13.5px] transition-colors ${at === t.href ? "bg-cx-sel font-medium" : "hover:bg-cx-hover"}`}>
            <Pic name={picOf(t.href)} size={28} /><span className="truncate">{t.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// The green side of the frame, as in Admissions: a mark and its name for each part of the work, the person at the foot. The pages of a part open
// beside it as pictures with their names, in a bubble whose corner points at the mark it came from.
export function Rail({ areas, foot }: { areas: MenuArea[]; foot: React.ReactNode }) {
  const path = usePathname(), at = findArea(path, areas), open = path === "/settings" ? "settings" : at?.area.id;
  const [show, setShow] = useState<string | null>(null), [low, setLow] = useState(false);
  const box = useRef<HTMLElement>(null), wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!show) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShow(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setShow(null); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [show]);
  const raise = (el: Element, id: string) => { setLow(el.getBoundingClientRect().top > window.innerHeight * 0.42); setShow(id); };
  const enter = (e: React.PointerEvent, id: string) => { if (e.pointerType !== "mouse") return; const el = e.currentTarget; clearTimeout(wait.current); wait.current = setTimeout(() => raise(el, id), show ? 0 : 90); };
  const leave = (e: React.PointerEvent) => { if (e.pointerType !== "mouse") return; clearTimeout(wait.current); wait.current = setTimeout(() => setShow(null), 180); };
  const mark = (on: boolean) => `relative flex h-[54px] w-[76px] flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-center text-[11px] font-medium leading-none tracking-[-0.01em] text-white outline-white transition-colors [@media(max-height:760px)]:h-[45px] ${on ? "bg-white/20" : "hover:bg-white/12"}`;
  return (
    <nav ref={box} aria-label="Menu" onPointerLeave={leave} className="frame-main fixed bottom-0 left-0 top-14 z-40 hidden w-[84px] flex-col items-center gap-0.5 pb-3 pt-2 lg:flex print:hidden">
      {areas.map((a) => {
        const here = open === a.id, name = <><Icon name={a.icon} size={22} /><span className="line-clamp-2">{a.label}</span></>;
        if (pagesOf(a).length < 2) return <Link key={a.id} href={a.href} aria-label={a.label} onPointerEnter={() => setShow(null)} aria-current={here ? "page" : undefined} className={mark(here)}>{name}</Link>;
        const up = show === a.id;
        return (
          <div key={a.id} className="relative" onPointerEnter={(e) => enter(e, a.id)}>
            <button type="button" aria-expanded={up} onClick={(e) => { clearTimeout(wait.current); raise(e.currentTarget, a.id); }} className={mark(here || up)}>{name}</button>
            {up && (
              <div className={`absolute left-[70px] pl-4 ${low ? "bottom-0" : "top-0"}`}>
                <span aria-hidden="true" className={`absolute left-[9px] z-10 h-3.5 w-3.5 rotate-45 border-b border-l border-cx-edge bg-white ${low ? "bottom-[20px]" : "top-[20px]"}`} />
                <div className={`edge max-h-[72dvh] overflow-y-auto rounded-xl bg-white p-2 text-cx-text shadow-[0_8px_28px_rgb(10_60_35/0.14)] ${pagesOf(a).length > 7 ? "w-[470px]" : "w-[250px]"}`}>
                  <p className="px-2.5 pb-1.5 pt-1 text-[14px] font-semibold">{a.label}</p>
                  <Pages a={a} at={at?.tab.href} done={() => setShow(null)} />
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
