"use client";
import { useState } from "react";
import { Picker } from "@/components/picker";
import { rupees, short } from "@/lib/money-short";
import { Coin } from "@/components/coins";
import { Water, type Tone } from "@/components/water";
import { Icon, type IconName } from "@/components/icons";

export type Used = { feature: string; uses: number; tokens: number; seconds: number; paise: number };
export type Period = { key: string; features: Used[] };
export const PERIOD: Record<string, string> = { today: "Today", yesterday: "Yesterday", month: "This month", last_month: "Last month", all: "Till date" };
const n = (x: number) => x.toLocaleString("en-IN");
/** Nothing used: no zero and no icon beside it (owner, 29 Dec 2026). */
const None = () => <span className="font-normal text-cx-text-2">N/A</span>;

/** What was used in the chosen time, one water column per feature. */
export function UsedBlock({ periods, features }: { periods: Period[]; features: { key: string; name: string; icon: IconName; tone: Tone }[] }) {
  const [key, setKey] = useState("month"), now = periods.find((p) => p.key === key)?.features ?? [];
  const most = Math.max(0, ...now.map((m) => m.tokens)), sum = (k: "tokens" | "paise") => now.reduce((a, m) => a + m[k], 0);
  return (
    <section className="edge flex min-h-[164px] justify-between gap-3 rounded-xl bg-white p-5">
      <div className="flex min-w-0 flex-col items-start">
        <h2 className="sr-only">Used</h2>
        <Picker label="Time" value={key} options={periods.map((p) => [p.key, `Used ${PERIOD[p.key]!.toLowerCase()}`])} onPick={setKey} className="filter-grey -mt-1.5 h-8 rounded-lg px-2.5 text-[13.5px]" />
        <p className="mt-1.5 text-[23px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{sum("tokens") ? <>{n(sum("tokens"))}<span className="sr-only"> tokens used</span></> : "N/A"}</p>
        {sum("paise") > 0 && <p className="mt-auto flex items-center gap-2 pt-3 text-[14px] font-medium tabular-nums"><Coin kind="note" size={26} />{rupees(sum("paise"))}</p>}
      </div>
      <ul className="flex gap-2 sm:gap-4">
        {features.map((f) => {
          const used = now.find((m) => m.feature === f.key)?.tokens ?? 0;
          return (
            <li key={f.key} className="flex w-6 flex-col items-center gap-2.5 sm:w-8" title={`${f.name}: ${n(used)} tokens`}>
              <span className="relative w-full flex-1 overflow-hidden rounded-md bg-[#f1f3f8]"><Water tone={f.tone} level={most ? used / most : 0} /></span>
              <Icon name={f.icon} size={18} /><span className="sr-only">{f.name}: {n(used)} tokens</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Today, yesterday, this month, last month and till date, side by side for every feature. */
export function UsedTable({ periods, features }: { periods: Period[]; features: { key: string; name: string; icon: IconName }[] }) {
  const get = (p: Period, f: string) => p.features.find((x) => x.feature === f);
  const cell = (tokens: number, paise: number, strong?: boolean) => tokens ? <><span className={`flex items-center justify-end gap-1.5 ${strong ? "font-semibold" : ""}`}><Coin kind="token" size={16} />{short(tokens)}</span><span className="mt-1 flex items-center justify-end gap-1.5 text-[12.5px]">{paise ? <><Coin kind="note" size={19} />{rupees(paise)}</> : "Free"}</span></> : <None />;
  const all = (p: Period, k: "tokens" | "paise") => p.features.reduce((a, x) => a + x[k], 0);
  return (
    <>
    <dl className="divide-y divide-cx-line px-5 pb-2 text-[13.5px] tabular-nums md:hidden">
      {periods.map((p) => <div key={p.key} className="flex h-12 items-center justify-between gap-4"><dt>{PERIOD[p.key]}</dt><dd className="flex items-center gap-5">{all(p, "tokens") ? <><span className="flex items-center gap-1.5"><Coin kind="token" size={17} />{short(all(p, "tokens"))}</span><span className="flex w-[88px] items-center justify-end gap-1.5 font-semibold">{all(p, "paise") ? <><Coin kind="note" size={20} />{rupees(all(p, "paise"))}</> : "Free"}</span></> : <None />}</dd></div>)}
    </dl>
    <div className="hidden overflow-x-auto px-5 pb-3 md:block">
      <table className="w-full min-w-[620px] text-[13.5px] tabular-nums">
        <thead><tr className="bg-[#f4f5fb] text-[12.5px]"><th className="h-10 rounded-l-md px-4 text-left font-semibold">Feature</th>{periods.map((p) => <th key={p.key} className="px-3 text-right font-semibold last:rounded-r-md last:pr-4">{PERIOD[p.key]}</th>)}</tr></thead>
        <tbody>
          {features.map((f) => <tr key={f.key} className="border-b border-cx-line"><th scope="row" className="h-[62px] px-4 text-left font-medium"><span className="flex items-center gap-2.5"><Icon name={f.icon} size={20} className="text-cx-blue" />{f.name}</span></th>{periods.map((p) => <td key={p.key} className="px-3 text-right last:pr-4">{cell(get(p, f.key)?.tokens ?? 0, get(p, f.key)?.paise ?? 0)}</td>)}</tr>)}
          <tr><th scope="row" className="h-[62px] px-4 text-left font-semibold">Total</th>{periods.map((p) => <td key={p.key} className="px-3 text-right last:pr-4">{cell(all(p, "tokens"), all(p, "paise"), true)}</td>)}</tr>
        </tbody>
      </table>
    </div>
    </>
  );
}

/** Two lists in one place, one shown at a time. */
export function TwoLists({ tabs }: { tabs: [string, React.ReactNode][] }) {
  const [at, setAt] = useState(0);
  return (
    <section className="edge mt-4 rounded-xl bg-white pt-3">
      <div role="tablist" className="flex gap-6 px-5">{tabs.map(([t], i) => <button key={t} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)} className={`border-b-2 pb-2 pt-1.5 text-[15px] ${i === at ? "border-cx-blue font-semibold" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{t}</button>)}</div>
      {tabs.map(([t, body], i) => <div key={t} role="tabpanel" hidden={i !== at} className="pb-3 pt-4">{body}</div>)}
    </section>
  );
}
