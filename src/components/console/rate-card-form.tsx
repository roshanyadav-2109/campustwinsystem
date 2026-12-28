"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createRateCard } from "@/app/console/sales-actions";
import { btnPrimary, inputCls, labelCls } from "@/components/console/ui";
import type { Card } from "@/lib/sales";

const n = (s: string) => (s.trim() === "" ? NaN : Number(s));
const nn = (s: string) => (s.trim() === "" ? null : Number(s));
const Req = () => <span data-req aria-hidden className="text-cx-bad"> *</span>;
function H({ children }: { children: React.ReactNode }) { return <h3 className="mb-2 mt-1 text-[14px] font-semibold text-cx-text">{children}</h3>; }
type Setup = { up_to: string; fee: string }[];

function Num({ label, value, set, id }: { label: string; value: string; set: (v: string) => void; id: string }) {
  return <div><label className={labelCls} htmlFor={id}>{label}<Req /></label><input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} className={inputCls} /></div>;
}

// A new rate card version: starts as a copy of the version shown, and is saved as a new row (old ones never change).
export function RateCardForm({ base }: { base: Card }) {
  const router = useRouter();
  const s = (v: number | null | undefined) => (v == null ? "" : String(v));
  const [cp, setCp] = useState(s(base.college.pct)); const [cmin, setCmin] = useState(s(base.college.min)); const [cmax, setCmax] = useState(s(base.college.max));
  const [sm, setSm] = useState(s(base.school.base_month));
  const [tiers, setTiers] = useState(base.school.tiers.map((t) => ({ name: t.name, max_fee: s(t.max_fee), mult: s(t.mult) })));
  const [bands, setBands] = useState(base.volume_bands.map((b) => ({ from: s(b.from), pct: s(b.pct) })));
  const [com, setCom] = useState({ "1": s(base.commitment["1"]), "2": s(base.commitment["2"]), "3": s(base.commitment["3"]) });
  const [inc, setInc] = useState(s(base.yearly_increase_pct));
  const [pay, setPay] = useState({ yearly: s(base.payment.yearly), quarterly: s(base.payment.quarterly), monthly: s(base.payment.monthly), batch: s(base.payment.batch) });
  const mk = (k: "school" | "college" | "university"): Setup => base.setup[k].map((r) => ({ up_to: s(r.up_to), fee: s(r.fee) }));
  const [setup, setSetup] = useState<Record<"school" | "college" | "university", Setup>>({ school: mk("school"), college: mk("college"), university: mk("university") });
  const [gst, setGst] = useState(s(base.gst_pct)); const [cost, setCost] = useState(s(base.cost_per_student_year));
  const [lc, setLc] = useState(s(base.discount_limit.csm)); const [lo, setLo] = useState(s(base.discount_limit.owner));
  const [eff, setEff] = useState(new Date().toISOString().slice(0, 10)); const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false); const [pending, start] = useTransition();

  const build = (): Card => ({
    college: { pct: n(cp), min: n(cmin), max: n(cmax) },
    school: { base_month: n(sm), tiers: tiers.map((t) => ({ name: t.name.trim(), max_fee: nn(t.max_fee), mult: n(t.mult) })) },
    volume_bands: bands.map((b) => ({ from: n(b.from), pct: n(b.pct) })),
    commitment: { "1": n(com["1"]), "2": n(com["2"]), "3": n(com["3"]) },
    yearly_increase_pct: n(inc),
    payment: { yearly: n(pay.yearly), quarterly: n(pay.quarterly), monthly: n(pay.monthly), batch: n(pay.batch) },
    setup: { school: setup.school.map((r) => ({ up_to: nn(r.up_to), fee: n(r.fee) })), college: setup.college.map((r) => ({ up_to: nn(r.up_to), fee: n(r.fee) })), university: setup.university.map((r) => ({ up_to: nn(r.up_to), fee: n(r.fee) })) },
    gst_pct: n(gst), cost_per_student_year: n(cost), discount_limit: { csm: n(lc), owner: n(lo) },
  });
  const submit = () => start(async () => {
    const c = build();
    const r = await createRateCard(JSON.parse(JSON.stringify(c, (_k, v) => (typeof v === "number" && isNaN(v) ? "x" : v))) as Card, eff, note);
    if (r.ok) { setOk(true); setErr(null); router.refresh(); } else { setOk(false); setErr(r.error ?? "Could not save."); }
  });
  const rm = "h-8 px-2 text-cx-muted hover:text-cx-bad";

  return (
    <div className="space-y-6">
      <section><H>College and university: percentage of the average yearly fee</H>
        <div className="grid gap-3 sm:grid-cols-3"><Num id="rc-cp" label="Percentage of yearly fee" value={cp} set={setCp} /><Num id="rc-cmin" label="Minimum per student per year (₹)" value={cmin} set={setCmin} /><Num id="rc-cmax" label="Maximum per student per year (₹)" value={cmax} set={setCmax} /></div></section>
      <section><H>School: per student per month, by yearly fee tier</H>
        <div className="mb-3 max-w-xs"><Num id="rc-sm" label="Base rate per student per month (₹)" value={sm} set={setSm} /></div>
        <div className="space-y-2">{tiers.map((t, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
            <div><label className={labelCls} htmlFor={`rc-tn${i}`}>Tier name</label><input id={`rc-tn${i}`} value={t.name} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor={`rc-tf${i}`}>Yearly fee up to (₹, empty = no limit)</label><input id={`rc-tf${i}`} inputMode="numeric" value={t.max_fee} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, max_fee: e.target.value } : x)))} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor={`rc-tm${i}`}>Multiplier</label><input id={`rc-tm${i}`} inputMode="decimal" value={t.mult} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, mult: e.target.value } : x)))} className={inputCls} /></div>
            <button type="button" aria-label="Remove tier" className={rm} onClick={() => setTiers(tiers.filter((_, j) => j !== i))}>×</button>
          </div>))}
          <button type="button" className="text-[13px] text-cx-link hover:underline" onClick={() => setTiers([...tiers, { name: "", max_fee: "", mult: "1" }])}>Add a tier</button></div></section>
      <section><H>Volume discount by number of students</H>
        <div className="space-y-2">{bands.map((b, i) => (
          <div key={i} className="grid max-w-md grid-cols-[1fr_1fr_auto] items-end gap-2">
            <div><label className={labelCls} htmlFor={`rc-bf${i}`}>From students</label><input id={`rc-bf${i}`} inputMode="numeric" value={b.from} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor={`rc-bp${i}`}>Discount %</label><input id={`rc-bp${i}`} inputMode="decimal" value={b.pct} onChange={(e) => setBands(bands.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} className={inputCls} /></div>
            <button type="button" aria-label="Remove band" className={rm} onClick={() => setBands(bands.filter((_, j) => j !== i))}>×</button>
          </div>))}
          <button type="button" className="text-[13px] text-cx-link hover:underline" onClick={() => setBands([...bands, { from: "", pct: "" }])}>Add a band</button></div></section>
      <section><H>Commitment discount and yearly increase</H>
        <div className="grid gap-3 sm:grid-cols-4"><Num id="rc-c1" label="1 year, discount %" value={com["1"]} set={(v) => setCom({ ...com, "1": v })} /><Num id="rc-c2" label="2 years, discount %" value={com["2"]} set={(v) => setCom({ ...com, "2": v })} /><Num id="rc-c3" label="3 years, discount %" value={com["3"]} set={(v) => setCom({ ...com, "3": v })} /><Num id="rc-inc" label="Yearly increase % (0 = none)" value={inc} set={setInc} /></div></section>
      <section><H>Payment plan: extra % on the price (negative = discount)</H>
        <div className="grid gap-3 sm:grid-cols-4"><Num id="rc-py" label="Yearly upfront" value={pay.yearly} set={(v) => setPay({ ...pay, yearly: v })} /><Num id="rc-pq" label="Quarterly" value={pay.quarterly} set={(v) => setPay({ ...pay, quarterly: v })} /><Num id="rc-pm" label="Monthly" value={pay.monthly} set={(v) => setPay({ ...pay, monthly: v })} /><Num id="rc-pb" label="Per batch, whole course" value={pay.batch} set={(v) => setPay({ ...pay, batch: v })} /></div></section>
      <section><H>One-time set-up and data migration fee, by size (students in year 1)</H>
        {(["school", "college", "university"] as const).map((k) => (
          <div key={k} className="mb-3"><p className="mb-1 text-[13px] font-medium capitalize text-cx-text-2">{k}</p>
            <div className="space-y-2">{setup[k].map((r, i) => (
              <div key={i} className="grid max-w-md grid-cols-[1fr_1fr_auto] items-end gap-2">
                <div><label className="sr-only" htmlFor={`rc-s${k}u${i}`}>Up to students</label><input id={`rc-s${k}u${i}`} placeholder="Up to students (empty = any)" inputMode="numeric" value={r.up_to} onChange={(e) => setSetup({ ...setup, [k]: setup[k].map((x, j) => (j === i ? { ...x, up_to: e.target.value } : x)) })} className={inputCls} /></div>
                <div><label className="sr-only" htmlFor={`rc-s${k}f${i}`}>Fee</label><input id={`rc-s${k}f${i}`} placeholder="Fee (₹)" inputMode="numeric" value={r.fee} onChange={(e) => setSetup({ ...setup, [k]: setup[k].map((x, j) => (j === i ? { ...x, fee: e.target.value } : x)) })} className={inputCls} /></div>
                <button type="button" aria-label="Remove row" className={rm} onClick={() => setSetup({ ...setup, [k]: setup[k].filter((_, j) => j !== i) })}>×</button>
              </div>))}
              <button type="button" className="text-[13px] text-cx-link hover:underline" onClick={() => setSetup({ ...setup, [k]: [...setup[k], { up_to: "", fee: "" }] })}>Add a size</button></div></div>))}</section>
      <section><H>Tax, our cost and discount limits</H>
        <div className="grid gap-3 sm:grid-cols-4"><Num id="rc-gst" label="GST %" value={gst} set={setGst} /><Num id="rc-cost" label="Our cost per student per year (₹, for margin)" value={cost} set={setCost} /><Num id="rc-lc" label="Default limit for others, %" value={lc} set={setLc} /><Num id="rc-lo" label="Owner can give up to %" value={lo} set={setLo} /></div></section>
      <section className="grid gap-3 sm:grid-cols-3">
        <div><label className={labelCls} htmlFor="rc-eff">Effective from<Req /></label><input id="rc-eff" type="date" value={eff} onChange={(e) => setEff(e.target.value)} className={inputCls} /></div>
        <div className="sm:col-span-2"><label className={labelCls} htmlFor="rc-note">What changed and why</label><input id="rc-note" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></div>
      </section>
      <div className="flex items-center gap-3"><button type="button" className={btnPrimary} disabled={pending} onClick={submit}>{pending ? "Saving" : "Save as a new version"}</button>
        {err && <p role="alert" className="text-[13px] text-cx-bad">{err}</p>}{ok && <p role="status" className="text-[13px] text-cx-ok">Saved as a new version.</p>}</div>
    </div>
  );
}
