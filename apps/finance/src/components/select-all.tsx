"use client";
import { useEffect, useRef, useState } from "react";

const boxes = (form: string, name: string) =>
  Array.from(document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`)).filter((b) => (b.form?.id ?? "") === form && !b.disabled);

// "Select all" for the tick boxes of one form (the boxes may sit in table rows, tied to the form by its id).
export function SelectAll({ form, name, label = "Select all" }: { form: string; name: string; label?: string }) {
  const [on, setOn] = useState(false);
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-cx-text-2">
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); const all = boxes(form, name); for (const b of all) b.checked = e.target.checked; document.getElementById(form)?.dispatchEvent(new Event("change")); }} className="h-4 w-4" />
      {label}
    </label>
  );
}

// Live total of the ticked boxes that carry data-amount (money in is positive, money out negative), for each named group.
export function TickTotals({ form, groups }: { form: string; groups: { name: string; label: string }[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [sums, setSums] = useState<number[]>(groups.map(() => 0));
  useEffect(() => {
    const f = document.getElementById(form);
    if (!f) return;
    const sync = () => setSums(groups.map((g) => Math.round(boxes(form, g.name).filter((b) => b.checked).reduce((s, b) => s + Number(b.dataset.amount || 0), 0) * 100) / 100));
    sync();
    f.addEventListener("change", sync);
    return () => f.removeEventListener("change", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);
  const fmt = (n: number) => (n < 0 ? "out " : n > 0 ? "in " : "") + "₹" + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const gap = sums.length === 2 ? Math.round((sums[0] - sums[1]) * 100) / 100 : 0;
  return (
    <span ref={ref} aria-live="polite" className="text-[13px] tabular-nums text-cx-text-2">
      {groups.map((g, i) => <span key={g.name} className="mr-3">{g.label}: {fmt(sums[i])}</span>)}
      {sums.length === 2 && (sums[0] !== 0 || sums[1] !== 0) && (gap === 0
        ? <span className="font-medium text-cx-text">They agree.</span>
        : <span className="font-medium text-cx-bad">Difference ₹{Math.abs(gap).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>)}
    </span>
  );
}
