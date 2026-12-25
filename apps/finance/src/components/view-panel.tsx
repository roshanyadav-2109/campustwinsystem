"use client";
// The dashboard's "View" side panel (owner, 25 Dec 2026): show amounts in rupees or another currency, full or short,
// Indian or international style. Plain lists with a tick on the chosen row, as iPhone Settings; each currency row carries
// its rate, so there is no separate rate table. Saved for this browser; only how figures are shown changes.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { VIEW_COOKIE, type MoneyView } from "@/lib/money-view";

export type Rate = { currency: string; rate: number; on: string };

const NAME: Record<string, string> = { INR: "Rupees", USD: "US dollar", EUR: "Euro", GBP: "British pound", AED: "UAE dirham", SGD: "Singapore dollar", AUD: "Australian dollar", CAD: "Canadian dollar", JPY: "Japanese yen" };

const Tick = () => (
  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden className="shrink-0 text-[#0b9a4a]"><path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

function List<T extends string | boolean>({ title, value, rows, onPick }: { title: string; value: T; rows: { v: T; name: string; note?: string }[]; onPick: (v: T) => void }) {
  return (
    <section className="mb-7">
      <h3 className="mb-2 px-1 text-[13px] text-cx-muted">{title}</h3>
      <ul className="overflow-hidden rounded-[12px] bg-[#f4f5f7]" role="radiogroup" aria-label={title}>
        {rows.map((r, i) => (
          <li key={String(r.v)} className={i ? "border-t border-[#e6e8eb]" : ""}>
            <button type="button" role="radio" aria-checked={value === r.v} onClick={() => onPick(r.v)}
              className="flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#eceef1]">
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px]">{r.name}</span>
                {r.note && <span className="block text-[12.5px] text-cx-muted tabular-nums">{r.note}</span>}
              </span>
              {value === r.v && <Tick />}
            </button>
          </li>
        ))}
      </ul>
    </section>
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
              <List title="Show amounts in" value={v.cur} onPick={(cur) => save({ ...v, cur })}
                rows={[{ v: "INR", name: "Rupees" }, ...rates.map((r) => ({ v: r.currency, name: NAME[r.currency] ?? r.currency, note: `₹${r.rate.toLocaleString("en-IN", { maximumFractionDigits: 4 })} for 1 ${r.currency}, ${r.on}` }))]} />
              <List title="Numbers" value={v.full} onPick={(full) => save({ ...v, full })}
                rows={[{ v: true, name: "Full", note: v.intl ? "1,234,567" : "12,34,567" }, { v: false, name: "Short", note: v.intl ? "1.2M" : "12.3 L" }]} />
              <List title="Style" value={v.intl} onPick={(intl) => save({ ...v, intl })}
                rows={[{ v: false, name: "Indian", note: "Thousand, lakh, crore" }, { v: true, name: "International", note: "Thousand, million, billion" }]} />
              <p className="px-1 pb-8 text-[13px]">
                {rates.length ? null : <span className="block pb-1 text-cx-muted">Add exchange rates to show amounts in another currency.</span>}
                <Link href="/forex" className="font-medium text-cx-link hover:underline">Exchange rates</Link>
              </p>
              {pending && <p className="sr-only" role="status">Updating</p>}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
