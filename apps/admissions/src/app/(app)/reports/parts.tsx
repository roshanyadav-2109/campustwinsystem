import { btnGhost } from "@/components/ui";

export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "");
export const rupees = (n: number | null | undefined) => (n == null ? "" : `₹${Math.round(n).toLocaleString("en-IN")}`);

/** Named bars against the biggest one: a mark or chip, the bar, the number. */
export function BarRows({ rows, colour = "#2784ee", wide }: { rows: { key: string; label: React.ReactNode; value: number; text?: React.ReactNode }[]; colour?: string; wide?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-3 text-[13px]">
          <span className={`min-w-0 shrink-0 truncate ${wide ? "w-[140px] sm:w-[190px]" : "w-[120px] sm:w-[140px]"}`}>{r.label}</span>
          <span aria-hidden="true" className="h-[8px] min-w-0 flex-1 overflow-hidden rounded-full bg-[#eef1f7]"><span className="block h-full rounded-full" style={{ width: `${r.value ? Math.max(2, (r.value / max) * 100) : 0}%`, background: colour }} /></span>
          <span className="min-w-[44px] shrink-0 text-right font-semibold tabular-nums">{r.text ?? r.value.toLocaleString("en-IN")}</span>
        </li>
      ))}
    </ul>
  );
}

/** From and until, sent in the address; `keep` carries the other choices along. */
export function DateRange({ action, from, to, keep }: { action: string; from: string | null; to: string | null; keep?: Record<string, string> }) {
  return (
    <form action={action} className="col-span-2 flex flex-wrap items-center gap-2 text-[13px] text-cx-text-2">
      {Object.entries(keep ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input name="from" type="date" aria-label="From" defaultValue={from ?? ""} className="filter-grey h-9 min-w-0 flex-1 rounded-lg px-3 text-[13px] outline-none sm:flex-none" />
      <span>to</span>
      <input name="to" type="date" aria-label="Until" defaultValue={to ?? ""} className="filter-grey h-9 min-w-0 flex-1 rounded-lg px-3 text-[13px] outline-none sm:flex-none" />
      <button className={btnGhost}>Show</button>
    </form>
  );
}
