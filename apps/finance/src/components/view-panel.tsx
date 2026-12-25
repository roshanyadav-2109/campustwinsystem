"use client";
// The dashboard's "View" side panel (owner, 25 Dec 2026): show amounts in rupees or another currency, full or short,
// Indian or international style, and the rates used. Saved for this browser; only how figures are shown changes.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { VIEW_COOKIE, type MoneyView } from "@/lib/money-view";

export type Rate = { currency: string; rate: number; on: string };

function Seg<T extends string | boolean>({ label, value, options, onPick }: { label: string; value: T; options: [T, string, string][]; onPick: (v: T) => void }) {
  return (
    <fieldset className="mb-6">
      <legend className="mb-2 text-[13px] font-semibold">{label}</legend>
      <div className="grid gap-1 rounded-[12px] bg-[#eef0f3] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([v, name, eg]) => (
          <button key={String(v)} type="button" onClick={() => onPick(v)} aria-pressed={value === v}
            className={`rounded-[9px] px-3 py-2 text-center transition-all ${value === v ? "bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]" : "text-[#3f444d] hover:text-cx-text"}`}>
            <span className="block text-[13.5px] font-semibold">{name}</span>
            <span className="block text-[12px] text-cx-muted tabular-nums">{eg}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function ViewPanel({ view, rates }: { view: MoneyView; rates: Rate[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(view);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open]);
  const save = (next: MoneyView) => {
    setV(next);
    document.cookie = `${VIEW_COOKIE}=${encodeURIComponent(JSON.stringify(next))}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  const label = `${v.cur === "INR" ? "₹" : v.cur}, ${v.full ? "full" : "short"}, ${v.intl ? "international" : "Indian"}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="h-10 rounded-[10px] border border-cx-line bg-white px-3.5 text-[13.5px] font-medium hover:bg-cx-raised" aria-haspopup="dialog" title="How amounts are shown">
        View: <span className="font-normal text-cx-muted">{label}</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-label="How amounts are shown">
          <div className="absolute inset-0 bg-black/20" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-[400px] max-w-full flex-col overflow-y-auto overflow-x-hidden bg-white shadow-[0_16px_48px_rgba(0,0,0,0.18)]">
            <div className="flex items-center gap-3 px-6 pb-2 pt-6">
              <h2 className="text-[18px] font-semibold">How amounts are shown</h2>
              <button type="button" onClick={() => setOpen(false)} className="ml-auto rounded-[8px] px-2 py-1 text-[13px] hover:bg-cx-raised">Close</button>
            </div>
            <div className="px-6 pt-4">
              <fieldset className="mb-6">
                <legend className="mb-2 text-[13px] font-semibold">Show amounts in</legend>
                <div className="grid grid-cols-3 gap-1 rounded-[12px] bg-[#eef0f3] p-1">
                  {[{ currency: "INR", rate: 1, on: "" }, ...rates].map((r) => (
                    <button key={r.currency} type="button" onClick={() => save({ ...v, cur: r.currency })} aria-pressed={v.cur === r.currency}
                      className={`rounded-[9px] px-3 py-2 text-center text-[13.5px] font-semibold transition-all ${v.cur === r.currency ? "bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]" : "text-[#3f444d] hover:text-cx-text"}`}>
                      {r.currency === "INR" ? "₹ Rupees" : r.currency}
                    </button>
                  ))}
                </div>
              </fieldset>
              <Seg label="Numbers" value={v.full} onPick={(full) => save({ ...v, full })}
                options={[[true, "Full", v.intl ? "1,234,567" : "12,34,567"], [false, "Short", v.intl ? "1.2M" : "12.3 L"]]} />
              <Seg label="Style" value={v.intl} onPick={(intl) => save({ ...v, intl })}
                options={[[false, "Indian", "Thousand, lakh, crore"], [true, "International", "Thousand, million, billion"]]} />

              <h3 className="mb-2 text-[13px] font-semibold">Rates</h3>
              {rates.length ? (
                <table className="w-full border-collapse overflow-hidden rounded-[10px] text-[13.5px] outline outline-1 outline-cx-line">
                  <thead><tr className="bg-[#f4f5f7] text-left"><th className="px-3 py-2 font-semibold">Currency</th><th className="px-3 py-2 text-right font-semibold">₹ for 1</th><th className="px-3 py-2 text-right font-semibold">Date</th></tr></thead>
                  <tbody>{rates.map((r) => (
                    <tr key={r.currency} className="border-t border-cx-line"><td className="px-3 py-2">{r.currency}</td><td className="px-3 py-2 text-right tabular-nums">{r.rate.toLocaleString("en-IN", { maximumFractionDigits: 4 })}</td><td className="px-3 py-2 text-right text-cx-muted">{r.on}</td></tr>
                  ))}</tbody>
                </table>
              ) : <p className="text-[13.5px] text-cx-muted">No rates yet. Add them to show amounts in another currency.</p>}
              <p className="mt-3 pb-8 text-[13px]"><Link href="/forex" className="font-medium text-cx-link hover:underline">Exchange rates</Link></p>
              {pending && <p className="sr-only" role="status">Updating</p>}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
