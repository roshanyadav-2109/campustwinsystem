import { cn } from "@/lib/utils";

// Small shared pieces for the graduation screens: a status dot with its word (never colour alone),
// a KPI tile, and Indian number / date formats.
export type Tone = "ok" | "warn" | "bad" | "none";
const DOT: Record<Tone, string> = { ok: "#16a34a", warn: "#d97706", bad: "#dc2626", none: "#a1a1aa" };

export function StatusDot({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]", className)}>
      <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: DOT[tone] }} />
      {children}
    </span>
  );
}

export function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-md border border-hair bg-surface px-4 py-3">
      <div className="text-[13px] text-ink-500">{label}</div>
      <div className="mt-0.5 text-[24px] font-semibold tabular-nums leading-8 text-ink-900">{value}</div>
      {hint && <div className="text-[12px] text-muted">{hint}</div>}
    </div>
  );
}

/** Today in India as YYYY-MM-DD (for "is the choice still open" style checks). */
export function istToday(): string { return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); }
export const inr = (n: number | null | undefined) => (n == null ? "" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
export const num = (n: number | null | undefined, d = 1) => (n == null ? "" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const day = (iso: string | null | undefined) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export function Note({ tone = "info", children }: { tone?: "info" | "warn" | "bad" | "ok"; children: React.ReactNode }) {
  const bg = { info: "#e8f0fe", warn: "#fdf3e4", bad: "#fdecec", ok: "#e8f5ec" }[tone];
  return <p className="rounded-md px-3 py-2 text-[13px] text-ink-900" style={{ background: bg }}>{children}</p>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly (readonly [T, string])[]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-4 border-b border-hair">
      {tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={cn("-mb-px border-b-2 px-0.5 pb-2 text-[13.5px]", value === k ? "border-ink-900 font-semibold text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900")}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** NEP request kinds (0956) in plain words. */
export const NEP_KIND: Record<"minor" | "honours" | "research" | "exit" | "reentry", string> = { minor: "Minor", honours: "Honours", research: "Honours with research", exit: "Exit with award", reentry: "Come back" };
