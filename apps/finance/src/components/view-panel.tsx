"use client";
// How amounts are shown on the dashboard (owner, 25 Dec 2026): three plain dropdowns on the page (currency, full or short,
// Indian or international) and a "Rates" side panel with the rates used. Saved for this browser; the books never change.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { VIEW_COOKIE, type MoneyView } from "@/lib/money-view";

export type Rate = { currency: string; rate: number; on: string };

const NAME: Record<string, string> = { INR: "Rupees", USD: "US dollar", EUR: "Euro", GBP: "British pound", AED: "UAE dirham", SGD: "Singapore dollar", AUD: "Australian dollar", CAD: "Canadian dollar", JPY: "Japanese yen" };
const sel = "h-10 cursor-pointer appearance-none rounded-[10px] border border-cx-line bg-white bg-[length:14px] bg-[right_10px_center] bg-no-repeat pl-3 pr-8 text-[13.5px] hover:bg-cx-raised focus:border-cx-line-strong focus:outline-none";
const caret = { backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='M5.5 8L10 12.5L14.5 8' fill='none' stroke='%2352525b' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")" };

export function ViewPanel({ view, rates, stacked }: { view: MoneyView; rates: Rate[]; stacked?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(view);
  const [, start] = useTransition();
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
  // in the sidebar: plain rows like the menu's own items, no boxes (owner, 25 Dec 2026)
  const row = "h-9 w-full cursor-pointer appearance-none rounded-[9px] border-0 bg-transparent bg-[length:14px] bg-[right_8px_center] bg-no-repeat pl-3 pr-8 text-left text-[13.5px] text-[#3f444d] hover:bg-[#f3f4f6] hover:text-cx-text focus:bg-[#f3f4f6] focus:outline-none";
  return (
    <div className={stacked ? "space-y-0.5" : "contents"}>
      <label className="sr-only" htmlFor="view-cur">Show amounts in</label>
      <select id="view-cur" value={v.cur} onChange={(e) => save({ ...v, cur: e.target.value })} className={stacked ? row : sel} style={caret} title="Show amounts in">
        <option value="INR">₹ Rupees</option>
        {rates.map((r) => <option key={r.currency} value={r.currency}>{NAME[r.currency] ?? r.currency} ({r.currency})</option>)}
      </select>
      <label className="sr-only" htmlFor="view-full">Numbers</label>
      <select id="view-full" value={v.full ? "full" : "short"} onChange={(e) => save({ ...v, full: e.target.value === "full" })} className={stacked ? row : sel} style={caret} title="Numbers">
        <option value="full">Full numbers</option>
        <option value="short">Short ({v.intl ? "K, M, B" : "K, L, Cr"})</option>
      </select>
      <label className="sr-only" htmlFor="view-intl">Style</label>
      <select id="view-intl" value={v.intl ? "intl" : "in"} onChange={(e) => save({ ...v, intl: e.target.value === "intl" })} className={stacked ? row : sel} style={caret} title="Style">
        <option value="in">Indian (12,34,567)</option>
        <option value="intl">International (1,234,567)</option>
      </select>
      <button type="button" onClick={() => setOpen(true)} className={stacked ? "h-9 w-full rounded-[9px] px-3 text-left text-[13.5px] text-[#3f444d] hover:bg-[#f3f4f6] hover:text-cx-text" : "h-10 rounded-[10px] border border-cx-line bg-white px-3.5 text-[13.5px] hover:bg-cx-raised"} aria-haspopup="dialog">Exchange rates</button>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-label="Exchange rates">
          <div className="absolute inset-0 bg-black/20" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-[400px] max-w-full flex-col overflow-y-auto overflow-x-hidden bg-white shadow-[0_16px_48px_rgba(0,0,0,0.18)]">
            <div className="flex items-center gap-3 px-6 pb-2 pt-6">
              <h2 className="text-[18px] font-semibold">Exchange rates</h2>
              <button type="button" onClick={() => setOpen(false)} className="ml-auto rounded-[8px] px-2 py-1 text-[13px] hover:bg-cx-raised">Close</button>
            </div>
            <div className="px-6 pt-4">
              {rates.length ? (
                <table className="w-full text-[13.5px]">
                  <thead><tr className="text-left"><th className="px-3 py-2 font-semibold">Currency</th><th className="px-3 py-2 text-right font-semibold">₹ for 1</th><th className="px-3 py-2 text-right font-semibold">Date</th></tr></thead>
                  <tbody>{rates.map((r) => (
                    <tr key={r.currency}><td className="px-3 py-2">{NAME[r.currency] ?? r.currency} ({r.currency})</td><td className="px-3 py-2 text-right tabular-nums">{r.rate.toLocaleString("en-IN", { maximumFractionDigits: 4 })}</td><td className="px-3 py-2 text-right text-cx-muted">{r.on}</td></tr>
                  ))}</tbody>
                </table>
              ) : <p className="text-[13.5px] text-cx-muted">No exchange rates yet.</p>}
              <p className="mt-4 pb-8 text-[13px]"><Link href="/forex" className="font-medium text-cx-link hover:underline">Change rates</Link></p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
