"use client";
import Link from "next/link";
import { useEffect, useRef, useTransition } from "react";
import { showSession } from "@/app/(app)/actions";
import { Icon } from "@/components/icons";

type S = { id: number; name: string; running: boolean; locked: boolean; shown: boolean };
export function YearSelect({ list, head }: { list: S[]; head: boolean }) {
  const box = useRef<HTMLDetailsElement>(null), [busy, go] = useTransition(), now = list.find((s) => s.shown);
  useEffect(() => {
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) box.current?.removeAttribute("open"); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") box.current?.removeAttribute("open"); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, []);
  if (!now) return null;
  return (
    <details ref={box} className={`relative ${busy ? "opacity-50" : ""}`}>
      <summary aria-label={`Session ${now.name}`} className="filter-grey flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-[13px] font-medium">
        <Icon name={now.locked ? "lock" : "calendar"} size={16} className="text-cx-text-2" />{now.name}<Icon name="chevron-down" size={13} className="text-cx-text-2" />
      </summary>
      <div className="edge absolute right-0 z-20 mt-1.5 w-[230px] rounded-xl bg-white p-1.5 shadow-[0_8px_28px_rgb(20_40_90/0.12)]">
        {list.map((s) => (
          <button key={s.id} type="button" disabled={busy} aria-current={s.shown || undefined} onClick={() => { box.current?.removeAttribute("open"); go(() => showSession(s.running ? 0 : s.id)); }}
            className={`flex h-10 w-full items-center justify-between gap-3 rounded-md px-3 text-left text-[13.5px] ${s.shown ? "bg-cx-sel font-medium" : "hover:bg-cx-hover"}`}>
            {s.name}<span className="flex items-center gap-1.5 text-[12.5px] font-normal text-cx-text-2">{s.locked ? <><Icon name="lock" size={14} />Locked</> : s.running ? "Running" : ""}</span>
          </button>
        ))}
        {head && <Link href="/settings/sessions" className="mt-1 flex h-10 items-center gap-2 rounded-md border-t border-cx-line px-3 text-[13.5px] font-medium text-cx-link hover:bg-cx-hover"><Icon name="settings" size={16} />Manage sessions</Link>}
      </div>
    </details>
  );
}
