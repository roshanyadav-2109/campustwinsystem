"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { previewQuote, saveQuote } from "@/app/console/sales-actions";
import { btnPrimary, inputCls, labelCls } from "@/components/console/ui";
import { PLAN_NAME, inr } from "@/lib/sales-shared";
import type { CalcInput, CalcResult, InstType } from "@/lib/sales";

type Camp = { name: string; students: string; staff: string; growth: string };
const Req = () => <span data-req aria-hidden className="text-cx-bad"> *</span>;
const row = (k: string, v: React.ReactNode, strong?: boolean) => (
  <div key={k} className={`flex items-baseline justify-between gap-4 py-1 text-[13.5px] ${strong ? "font-semibold text-cx-text" : "text-cx-text-2"}`}><span>{k}</span><span className="tabular-nums">{v}</span></div>
);

// The calculator on a lead: runs by itself as soon as there are students and a fee; the database does the arithmetic.
export function QuoteCalculator({ leadId, type, fee, feeConfirmed, initial, number, cardId, role, defaultErp, myLimit = null, leadStudents = null, leadCampuses = 1 }: {
  leadId: number; type: InstType; fee: number | null; feeConfirmed: boolean; initial: CalcInput | null; number: string | null; cardId: number | null;
  role: "owner" | "officer"; defaultErp: number | null;
  /** the lead's own student count and campuses: a new quote starts from them (tester issue 2, 13 Dec) */
  leadStudents?: number | null; leadCampuses?: number;
  /** the person's own discount limit (Team page); null = the rate card's default */
  myLimit?: number | null;
}) {
  const router = useRouter();
  const [camps, setCamps] = useState<Camp[]>(() => {
    if (initial?.campuses?.length) return initial.campuses.map((c) => ({ name: c.name, students: c.students ? String(c.students) : "", staff: c.staff != null ? String(c.staff) : "", growth: String(c.growth_pct ?? 0) }));
    // from the lead: its students shared over its campuses (the first takes what doesn't divide evenly)
    const n = Math.max(1, Math.min(20, Math.floor(leadCampuses || 1))); const total = leadStudents && leadStudents > 0 ? Math.floor(leadStudents) : 0;
    const each = Math.floor(total / n);
    return Array.from({ length: n }, (_, i) => ({ name: n === 1 ? "Main campus" : `Campus ${i + 1}`, students: total ? String(i === 0 ? total - each * (n - 1) : each) : "", staff: "", growth: "0" }));
  });
  const [years, setYears] = useState(initial?.years ?? 1);
  const [plan, setPlan] = useState(initial?.payment_plan ?? "yearly");
  const [disc, setDisc] = useState(String(initial?.discount_pct ?? 0));
  const [reason, setReason] = useState(initial?.discount_reason ?? "");
  const [lock, setLock] = useState(initial?.lock_price ?? false);
  const [setup, setSetup] = useState(initial?.include_setup ?? true);
  const [course, setCourse] = useState(String(initial?.course_years ?? 4));
  const [erp, setErp] = useState(String(initial?.current_erp_spend ?? defaultErp ?? ""));
  const [valid, setValid] = useState(() => new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const [res, setRes] = useState<CalcResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ver, setVer] = useState<number | null>(null);
  const [saving, startSave] = useTransition();
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const seq = useRef(0);

  const input = (): CalcInput => ({
    type, avg_fee: fee ?? undefined, years, payment_plan: plan, discount_pct: Number(disc) || 0, discount_reason: reason, lock_price: lock, course_years: Number(course) || 4,
    current_erp_spend: erp.trim() === "" ? null : Number(erp.replace(/,/g, "")), include_setup: setup, count_by: "users",
    campuses: camps.map((c) => ({ name: c.name, students: Number(c.students) || 0, staff: Number(c.staff) || 0, growth_pct: Number(c.growth) || 0 })),
  });
  // staff must be typed, 0 too: left empty, they would be missing from the price without anyone noticing
  const staffMissing = camps.some((c) => Number(c.students) > 0 && !/^\d+$/.test(c.staff.trim()));
  const ready = !!fee && camps.some((c) => Number(c.students) > 0) && !staffMissing;
  const key = JSON.stringify([camps, years, plan, disc, lock, setup, course, erp, fee]);
  useEffect(() => {
    if (!ready) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await previewQuote(cardId, input());
      if (n !== seq.current) return;
      if (r.error) { setErr(r.error); setRes(null); } else { setErr(null); setRes(r.result ?? null); setVer(r.version ?? null); }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, cardId]);

  const limit = res ? (role === "owner" ? res.limit_owner : (myLimit ?? res.limit_csm)) : null;
  const over = res && limit != null && res.discount_pct > limit;
  const upd = (i: number, k: keyof Camp, v: string) => setCamps(camps.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const save = () => startSave(async () => {
    const r = await saveQuote(leadId, input(), valid, number, cardId);
    if (r.ok && r.id) router.push(`/console/sales/quotes/${r.id}`); else setSaveErr(r.error ?? "Could not save.");
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        {!fee && <p className="text-[13.5px] text-cx-muted">Confirm the average yearly fee above first. The calculator runs as soon as there is a fee and a student count.</p>}
        {fee && !feeConfirmed && <p className="text-[13.5px] text-cx-warn">This uses a suggested fee nobody has confirmed. A quote cannot be saved until a CSM confirms it.</p>}
        <div className="space-y-2">
          <p className={labelCls}>Campuses and users</p>
          <p className="text-[13px] text-cx-text-2">A student with their parents is one user. Each teacher or staff member with a sign-in is one user. All pay the same rate.</p>
          <div aria-hidden className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_28px] gap-2 text-[12.5px] text-cx-muted"><span>Campus</span><span>Students</span><span>Teachers and staff</span><span>Student growth % a year</span></div>
          {camps.map((c, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_28px] items-end gap-2">
              <div><label className="sr-only" htmlFor={`c-n${i}`}>Campus name</label><input id={`c-n${i}`} value={c.name} placeholder="Campus" onChange={(e) => upd(i, "name", e.target.value)} className={inputCls} /></div>
              <div><label className="sr-only" htmlFor={`c-s${i}`}>Students</label><input id={`c-s${i}`} value={c.students} placeholder="Students" inputMode="numeric" onChange={(e) => upd(i, "students", e.target.value)} className={inputCls} /></div>
              <div><label className="sr-only" htmlFor={`c-t${i}`}>Teachers and staff</label><input id={`c-t${i}`} value={c.staff} placeholder="Staff" inputMode="numeric" onChange={(e) => upd(i, "staff", e.target.value)} className={inputCls} /></div>
              <div><label className="sr-only" htmlFor={`c-g${i}`}>Student growth % a year</label><input id={`c-g${i}`} value={c.growth} placeholder="0" inputMode="decimal" onChange={(e) => upd(i, "growth", e.target.value)} className={inputCls} /></div>
              <button type="button" aria-label="Remove campus" disabled={camps.length === 1} className="h-8 px-2 text-cx-muted hover:text-cx-bad disabled:opacity-30" onClick={() => setCamps(camps.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button type="button" className="text-[13px] text-cx-link hover:underline" onClick={() => setCamps([...camps, { name: "", students: "", staff: "", growth: "0" }])}>Add a campus</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="q-years">Years committed</label><select id="q-years" value={years} onChange={(e) => setYears(Number(e.target.value))} className={inputCls}><option value={1}>1 year</option><option value={2}>2 years</option><option value={3}>3 years</option></select></div>
          <div><label className={labelCls} htmlFor="q-plan">Payment plan</label><select id="q-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className={inputCls}>{Object.entries(PLAN_NAME).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          {plan === "batch" && <div><label className={labelCls} htmlFor="q-course">Course length (years)</label><input id="q-course" value={course} inputMode="numeric" onChange={(e) => setCourse(e.target.value)} className={inputCls} /></div>}
          <div><label className={labelCls} htmlFor="q-disc">Discount %</label><input id="q-disc" value={disc} inputMode="decimal" onChange={(e) => setDisc(e.target.value)} className={inputCls} />
            {limit != null && <p className="mt-1 text-[12px] text-cx-muted">Your limit is {limit}%.{over ? " Above it, an owner has to approve." : ""}</p>}</div>
          {Number(disc) > 0 && <div><label className={labelCls} htmlFor="q-reason">Reason for the discount<Req /></label><input id="q-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></div>}
          <div><label className={labelCls} htmlFor="q-erp">Their current ERP spend per year</label><input id="q-erp" value={erp} inputMode="numeric" onChange={(e) => setErp(e.target.value)} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="q-valid">Valid until</label><input id="q-valid" type="date" value={valid} onChange={(e) => setValid(e.target.value)} className={inputCls} /></div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13.5px] text-cx-text-2">
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={setup} onChange={(e) => setSetup(e.target.checked)} />Include the set-up fee</label>
          <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />Lock the price (no yearly increase)</label>
        </div>
      </div>

      <div className="rounded-lg border border-cx-line bg-cx-card p-4">
        {!ready ? <p className="text-[13.5px] text-cx-muted">{fee && staffMissing ? "Enter the teachers and staff too. Type 0 if there are none." : "Enter the students and staff of at least one campus."}</p>
          : err ? <p role="alert" className="text-[13.5px] text-cx-bad">{err}</p>
          : !res ? <p className="text-[13.5px] text-cx-muted">Working it out</p> : (
          <div>
            <p className="text-[12.5px] text-cx-muted">Rate card version {ver}{res.tier ? `, school tier ${res.tier}` : ""}</p>
            <p className="mt-1 text-[22px] font-semibold text-cx-text">{inr(res.per_student_year_one)} <span className="text-[13px] font-normal text-cx-muted">per user per year (year 1)</span></p>
            {res.per_student_whole_course != null && <p className="text-[13px] text-cx-text-2">Whole course ({res.course_years} years) per student, paid upfront per batch: {inr(res.per_student_whole_course)}</p>}
            <div className="mt-3 divide-y divide-cx-line">
              {res.yearly.map((y) => (
                <div key={y.year} className="py-2">
                  {row(`Year ${y.year}: ${y.students.toLocaleString("en-IN")} users at ${inr(y.price_per_student)}`, inr(y.amount))}
                  <p className="text-[12.5px] text-cx-muted">{(y.student_users ?? 0).toLocaleString("en-IN")} students and {(y.staff_users ?? 0).toLocaleString("en-IN")} staff</p>
                  {y.lines.length > 1 && y.lines.map((l) => <div key={l.campus} className="flex justify-between pl-3 text-[12.5px] text-cx-muted"><span>{l.campus}: {l.students.toLocaleString("en-IN")}</span><span className="tabular-nums">{inr(l.amount)}</span></div>)}
                  {(y.volume_pct > 0 || y.commit_pct > 0) && <p className="pl-0 text-[12px] text-cx-muted">Volume {y.volume_pct}% off, commitment {y.commit_pct}% off{y.surcharge_pct ? `, payment plan ${y.surcharge_pct > 0 ? "+" : ""}${y.surcharge_pct}%` : ""}</p>}
                </div>
              ))}
            </div>
            <div className="mt-2 border-t border-cx-line pt-2">
              {row("Subscription total", inr(res.subtotal))}
              {res.setup_fee > 0 && row("One-time set-up and data migration", inr(res.setup_fee))}
              {row(`GST ${res.gst_pct}%`, inr(res.gst))}
              {row("Total with GST", inr(res.total), true)}
            </div>
            {res.erp && <div className="mt-3 border-t border-cx-line pt-2">
              {row(`Their current ERP over ${res.years} year(s)`, inr(res.erp.contract_total))}
              {row("Saving with us", `${inr(res.erp.saving)}${res.erp.saving_pct != null ? ` (${res.erp.saving_pct}%)` : ""}`, true)}
            </div>}
            <div className="mt-3 border-t border-cx-line pt-2">
              <p className="text-[12.5px] text-cx-muted">Internal, never on the quote</p>
              {row(`Our cost at ${inr(res.margin.cost_per_student_year)} per user per year`, inr(res.margin.cost))}
              {row("Margin", `${inr(res.margin.margin)}${res.margin.margin_pct != null ? ` (${res.margin.margin_pct}%)` : ""}`, true)}
            </div>
            {res.warnings.map((w) => <p key={w} className="mt-2 text-[13px] text-cx-bad">{w}</p>)}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" className={btnPrimary} disabled={saving || !feeConfirmed} onClick={save}>{saving ? "Saving" : number ? "Save as a new revision" : over ? "Save and ask for approval" : "Save as a quote"}</button>
              {saveErr && <p role="alert" className="text-[13px] text-cx-bad">{saveErr}</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
