"use client";
// The fee graphs with their ticks: cash or the other ways of paying, and on the dues list how late.
import { useState } from "react";
import { BarList, CAT, Columns, Delta, FilterBar, inr } from "@/ui/parts";
import { Insight, InsightRow } from "@/ui/kit";
import { BlockTicks } from "@/ui/block-ticks";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import { DuesList } from "@/components/fees/fees-lists";
import { CopyNumbersButton, DemandNoticesButton, DuesExcelButton } from "@/components/fees/fees-downloads";
import { shortMoney } from "@/components/fees/fees-views";
import { fmtMoney, type DueRow } from "@/components/fees/shared";

const WAYS = [{ key: "cash", label: "Cash" }, { key: "other", label: "Other ways" }];
const one = (t: string[]) => (t.length === 1 ? t[0] : null);
const dayName = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

// Fees collected each day as columns (net of refunds). `days` oldest first; `cash` is the cash part of `amount`.
export function CollectionTicks({ days }: { days: { day: string; amount: number; cash: number }[] }) {
  const [ticks, setTicks] = useState<string[]>([]);
  const pick = one(ticks);
  const of = (d: (typeof days)[number]) => (pick === "cash" ? d.cash : pick === "other" ? Math.round((d.amount - d.cash) * 100) / 100 : d.amount);
  return (
    <>
      <Columns label="Fees collected each day" format={shortMoney} height={150} color={CAT[1]} empty="No fees yet"
        items={days.map((d) => ({ key: d.day, label: String(Number(d.day.slice(8, 10))), value: Math.max(0, of(d)), tip: `${dayName(d.day)} ${fmtMoney(of(d))}` }))} />
      {days.some((d) => d.cash !== 0) && days.some((d) => d.amount !== d.cash) && <BlockTicks label="Paid by" options={WAYS} value={ticks} onChange={setTicks} />}
    </>
  );
}

export type FeeSide = { mtd: number; change: number | null; total: number; vals: number[] };
// The office home: this month and the chosen span, then each day.
export function FeeCollected({ all, cash, other, days, spanLabel, graph, split }: {
  all: FeeSide; cash: FeeSide; other: FeeSide; days: { key: string; label: string; name: string }[]; spanLabel: string; graph: boolean; split: boolean;
}) {
  const [ticks, setTicks] = useState<string[]>([]);
  const pick = one(ticks), now = pick === "cash" ? cash : pick === "other" ? other : all;
  return (
    <>
      <FigBlocks><FigBlock label="This month" value={inr(now.mtd)}><Delta pct={now.change} /></FigBlock><FigBlock label={spanLabel} value={inr(now.total)} /></FigBlocks>
      {graph && <Columns label="Fees collected each day" height={150} format={inr} empty="No fees yet"
        items={now.total === 0 ? [] : days.map((d, i) => ({ key: d.key, label: d.label, value: now.vals[i], tip: `${d.name} ${inr(now.vals[i])}` }))} />}
      {split && <BlockTicks label="Paid by" options={WAYS} value={ticks} onChange={setTicks} />}
    </>
  );
}

const AGES: { key: string; label: string; has: (r: DueRow) => boolean }[] = [
  { key: "0", label: "Not late yet", has: (r) => !r.overdue },
  { key: "1", label: "Up to 30 days", has: (r) => r.overdue && r.daysOverdue >= 1 && r.daysOverdue <= 30 },
  { key: "31", label: "31 to 90 days", has: (r) => r.overdue && r.daysOverdue >= 31 && r.daysOverdue <= 90 },
  { key: "90", label: "Over 90 days", has: (r) => r.overdue && r.daysOverdue >= 91 },
];
// Who owes: the total, how late, the page's filters and the list. A tick under "How late" narrows the total, the list and
// what is downloaded from it.
export function DuesBlock({ rows, label, yearName, office, clear, none, children }: {
  rows: DueRow[]; label: string; yearName: string; office: boolean; clear: string | null; none: string; /** the filters */ children: React.ReactNode;
}) {
  const [ticks, setTicks] = useState<string[]>([]);
  const ages = AGES.map((a) => ({ ...a, value: rows.filter(a.has).reduce((n, r) => n + r.pending, 0) }));
  const some = ages.filter((a) => a.value > 0);
  const shown = ticks.length ? rows.filter((r) => AGES.some((a) => ticks.includes(a.key) && a.has(r))) : rows;
  const total = shown.reduce((n, r) => n + r.pending, 0);
  return (
    <>
      {rows.length > 0 && (
        <InsightRow>
          <Insight title="To collect" figure={fmtMoney(total)} word={`${shown.length} ${shown.length === 1 ? "student" : "students"} in ${label}`} />
          <Insight title="How late">
            <BarList label="Dues by how late" format={fmtMoney} empty="No dues"
              items={ages.map((a) => ({ key: a.key, label: a.label, value: a.value, text: fmtMoney(a.value), color: ticks.length && !ticks.includes(a.key) ? "color-mix(in srgb, var(--ct-bad) 30%, white)" : "var(--ct-bad)" }))} />
            {some.length > 1 && <BlockTicks label="How late" options={some.map((a) => ({ key: a.key, label: a.label }))} value={ticks} onChange={setTicks} />}
          </Insight>
        </InsightRow>
      )}
      <FilterBar label="Dues filters" clear={clear}
        right={shown.length > 0 && <><CopyNumbersButton rows={shown} /><DemandNoticesButton rows={shown} label={`${label} ${yearName}`} /><DuesExcelButton rows={shown} label={`${label} ${yearName}`} /></>}>
        {children}
      </FilterBar>
      <DuesList rows={shown} office={office} none={none} />
    </>
  );
}
