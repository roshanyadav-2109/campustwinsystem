"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { compare, switchRegime, type Compare, type Regime } from "./actions";
import { Section, btnPrimary, inputCls, labelCls } from "@/components/ui";

type Sec = { code: string; label: string; cap: number | null; kind: string };
const inr = (n: number) => "Rs " + Math.round(n).toLocaleString("en-IN");

export function CompareView({ employeeId, fy, sections }: { employeeId: number; fy: string; sections: Sec[] }) {
  const router = useRouter();
  const [data, setData] = useState<Compare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({}); // only what the person has changed
  const [metro, setMetro] = useState<boolean | null>(null);
  const [pending, start] = useTransition();
  const seq = useRef(0);

  function run(v: Record<string, string>, m: boolean | null) {
    const n = ++seq.current;
    const items: Record<string, number> = {};
    for (const [k, s] of Object.entries(v)) items[k] = Number(s) || 0;
    start(async () => {
      const r = await compare(employeeId, fy, items, m);
      if (n !== seq.current) return;
      if ("error" in r) { setError(r.error); return; }
      setError(null);
      setData(r.data);
    });
  }
  useEffect(() => { run({}, null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { setVals({}); setMetro(null); run({}, null); };

  async function doSwitch(regime: string) {
    setMsg(null);
    const r = await switchRegime(employeeId, fy, regime);
    if (r?.error) { setError(r.error); return; }
    setError(null);
    setMsg(r?.ok ?? "Done.");
    router.refresh();
    run(vals, metro);
  }

  if (error && !data) return <Section><p className="text-[13.5px] text-cx-bad">{error}</p></Section>;
  if (!data) return <Section><p className="text-[13.5px] text-cx-muted">Working it out...</p></Section>;
  const better = data.better;
  const byCode = new Map(data.items.map((i) => [i.code, i]));
  const ver = data.items.filter((i) => i.status === "verified");
  const pend = data.items.filter((i) => i.status !== "verified" && i.status !== "rejected");
  const why = better === "old"
    ? `The old regime gives you ${inr(data.old.deductions)} of deductions against ${inr(data.new.deductions)} in the new one. That lowers your taxable income to ${inr(data.old.taxable)} from ${inr(data.new.taxable)}, even though the old slabs are higher.`
    : `The new regime's lower slabs${data.new.rebate > 0 ? " and its rebate" : ""} give less tax than the ${inr(data.old.deductions)} of deductions in the old regime can offset.`;
  const row = (label: string, f: (r: Regime) => number, strong = false) => (
    <tr className={strong ? "border-t border-cx-border font-semibold" : ""}>
      <td className="py-1.5 pr-3 text-cx-text-2">{label}</td>
      <td className="py-1.5 pr-3 text-right tabular-nums">{inr(f(data.old))}</td>
      <td className="py-1.5 text-right tabular-nums">{inr(f(data.new))}</td>
    </tr>
  );
  const col = (r: "old" | "new", name: string) => (
    <div className={`rounded-md border p-3 ${better === r ? "border-cx-text bg-cx-subtle" : "border-cx-border"}`}>
      <div className="text-[12.5px] text-cx-muted">{name}{data.current_regime === r ? " (your current choice)" : ""}</div>
      <div className="mt-1 text-[22px] font-semibold tabular-nums">{inr(data[r].total_tax)}</div>
      <div className="text-[12.5px] text-cx-muted">tax for the year{better === r && data.saving > 0 ? `, ${inr(data.saving)} less` : ""}</div>
    </div>
  );

  return (
    <div className="space-y-5">
      {data.band !== "all" && <p className="text-[12.5px] text-cx-muted">Senior citizen slabs apply ({data.band === "super" ? "80 or older" : "60 or older"}) in the old regime.</p>}
      <Section title="Side by side" desc={`Projected income for the year ${inr(data.projected_income)}: ${inr(data.ytd_taxable)} already paid, ${inr(data.monthly_taxable)} a month for ${data.months_left} more month${data.months_left === 1 ? "" : "s"}${data.prev_income ? `, ${inr(data.prev_income)} from a previous employer` : ""}.`}>
        <div className="grid gap-3 sm:grid-cols-2">{col("old", "Old regime")}{col("new", "New regime")}</div>
        <table className="mt-4 w-full text-[13.5px]">
          <thead><tr className="text-left text-[12.5px] text-cx-muted"><th className="pb-1 font-medium">&nbsp;</th><th className="pb-1 pr-3 text-right font-medium">Old</th><th className="pb-1 text-right font-medium">New</th></tr></thead>
          <tbody>
            {row("Projected income", (r) => r.projected_income)}
            {row("Deductions allowed", (r) => r.deductions)}
            {row("Taxable income", (r) => r.taxable, true)}
            {row("Tax on slabs", (r) => r.slab_tax)}
            {row("Rebate", (r) => r.rebate)}
            {row("Surcharge", (r) => r.surcharge)}
            {row("Cess", (r) => r.cess)}
            {row("Total tax for the year", (r) => r.total_tax, true)}
            {row("Monthly tax deducted from now on", (r) => r.monthly_tds)}
          </tbody>
        </table>
        <p className="mt-3 text-[13.5px]"><b>The {better} regime is better{data.saving > 0 ? `, by ${inr(data.saving)} a year` : " (both come to the same)"}.</b> {why}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {data.current_regime !== better && data.saving > 0 && (
            <button className={btnPrimary} disabled={data.locked} onClick={() => doSwitch(better)}>Switch to the {better} regime</button>
          )}
          {data.current_regime === better && <span className="text-[13px] text-cx-muted">You are already on the better regime.</span>}
          {data.locked && <span className="text-[13px] text-cx-muted">The regime can no longer be changed for this year. Ask payroll.</span>}
        </div>
        {msg && <p className="mt-2 text-[13px] text-cx-ok">{msg}</p>}
        {error && <p className="mt-2 text-[13px] text-cx-bad">{error}</p>}
      </Section>

      <Section title="Try different amounts" desc="Type an amount to see what it would do. These are not saved; change your declaration to save them.">
        <div className="grid gap-3 sm:grid-cols-2">
          {sections.map((s) => {
            const i = byCode.get(s.code);
            return (
              <label key={s.code}>
                <span className={labelCls}>{s.label}{s.cap ? ` (up to ${inr(s.cap)})` : ""}</span>
                <input inputMode="numeric" className={inputCls} placeholder={String(i?.counted ?? 0)} value={vals[s.code] ?? ""} onChange={(e) => setVals({ ...vals, [s.code]: e.target.value.replace(/[^\d]/g, "") })} />
              </label>
            );
          })}
        </div>
        <label className="mt-3 flex items-center gap-2 text-[13.5px]">
          <input type="checkbox" checked={metro ?? data.metro} onChange={(e) => setMetro(e.target.checked)} /> Rent is paid in Delhi, Mumbai, Chennai or Kolkata
        </label>
        <div className="mt-3 flex gap-2">
          <button className={btnPrimary} disabled={pending} onClick={() => run(vals, metro)}>{pending ? "Working it out..." : "Compare again"}</button>
          <button className="text-[13px] text-cx-muted underline" onClick={reset}>Back to my declaration</button>
        </div>
      </Section>

      <Section title="Your declaration" desc="Verified amounts are checked by payroll. Pending amounts count until payroll checks the proofs.">
        {ver.length + pend.length === 0 ? <p className="text-[13.5px] text-cx-muted">Nothing declared yet.</p> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {([["Verified", ver], ["Pending", pend]] as const).map(([t, list]) => (
              <div key={t}>
                <div className="mb-1 text-[12.5px] font-medium text-cx-text-2">{t}</div>
                {list.length === 0 ? <p className="text-[13px] text-cx-muted">None</p> : list.map((i) => (
                  <div key={i.code} className="flex justify-between gap-3 py-0.5 text-[13.5px]"><span className="text-cx-text-2">{i.label ?? i.code}</span><span className="tabular-nums">{inr(t === "Verified" ? (i.verified ?? i.declared) : i.declared)}</span></div>
                ))}
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
