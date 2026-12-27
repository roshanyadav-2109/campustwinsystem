"use client";
import { useEffect, useRef, useState } from "react";

// Sticky bar at the foot of a long tick list (roll call, meal counter): a live count of the ticks, "tick all" and
// "clear" for the whole list, and the save button (children), so nobody scrolls to the bottom to save.
// Boxes marked data-skip are left alone by "tick all" (away on a pass, skipped the meal).
// `text` shows the count: {n} is the number ticked, {rest} is `total` less that.
export function TickBar({ name, text, total = 0, all, none, children }: { name: string; text: string; total?: number; all?: string; none?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const count = () => setN(form.querySelectorAll(`input[type=checkbox][name="${name}"]:checked`).length);
    const later = () => setTimeout(count, 0);
    count();
    form.addEventListener("change", count);
    form.addEventListener("reset", later);
    return () => { form.removeEventListener("change", count); form.removeEventListener("reset", later); };
  }, [name]);
  const setAll = (on: boolean) => {
    const form = ref.current?.closest("form");
    if (!form) return;
    form.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`).forEach((b) => { if (!b.disabled && (!on || !b.dataset.skip)) b.checked = on; });
    setN(form.querySelectorAll(`input[type=checkbox][name="${name}"]:checked`).length);
  };
  return (
    <div ref={ref} className="sticky bottom-[var(--mnav,0px)] z-10 flex flex-wrap items-center gap-2 rounded-[14px] bg-white px-5 py-3 shadow-[0_-4px_16px_rgba(16,24,40,0.08)]">
      {children}
      <span className="text-[13.5px] text-cx-text-2" aria-live="polite">{n === null ? "" : text.replace("{n}", String(n)).replace("{rest}", String(Math.max(0, total - n)))}</span>
      <span className="ml-auto flex gap-3 text-[13px]">
        {all && <button type="button" onClick={() => setAll(true)} className="text-cx-link hover:underline">{all}</button>}
        {none && <button type="button" onClick={() => setAll(false)} className="text-cx-muted hover:underline">{none}</button>}
      </span>
    </div>
  );
}
