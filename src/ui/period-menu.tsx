"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PERIODS, periodCookie, type PeriodKey } from "@/lib/periods";
import { Icon } from "@/ui/icon";

/** A card's time span as a small menu ("Last 30 days ▾"): the choice is remembered for that card and the page refreshes
 *  in place (owner, 26 Dec 2026). */
export function PeriodMenu({ card, value }: { card: string; value: PeriodKey }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const cur = PERIODS.find((p) => p.key === value) ?? PERIODS[4];
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const pick = (k: PeriodKey) => {
    setOpen(false);
    if (k === value) return;
    document.cookie = `${periodCookie(card)}=${k}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <div ref={box} className="ct-period" data-busy={busy || undefined}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {cur.label}<Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <ul role="listbox" aria-label="Time span">
          {PERIODS.map((p) => (
            <li key={p.key} role="option" aria-selected={p.key === value}>
              <button type="button" onClick={() => pick(p.key)}>{p.label}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
