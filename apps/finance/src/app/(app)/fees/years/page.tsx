import Link from "next/link";
import { feeCtx, campusCatalog, classWord } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { setYearPlan, presetYearPlan, addCampusStructures, copyYear, copyYearFy } from "../actions";

export const metadata = { title: "Fee years and instalments" };
const id = (s?: string) => (/^\d+$/.test(s ?? "") ? Number(s) : null);

type PlanRow = { no: number; label: string; due_date: string; percent: number };
type St = { id: number; name: string; campus_class_id: number; fee_structure_line: { amount: number }[] };

// One instalment plan per campus and academic year, copied to every class's structure of that year; structures made per class;
// last year's structures and plan copied forward. Finance-only books (no campuses) copy structures by financial year.
export default async function Years({ searchParams }: { searchParams: Promise<{ campus?: string; year?: string }> }) {
  const { db, org, readOnly } = await feeCtx("setup");
  const sp = await searchParams;
  const campuses = await campusCatalog(org.id);
  const l = loose(db);

  if (!campuses.length) {
    const { data } = await l.from("fee_structure").select("fy").eq("org_id", org.id).is("campus_class_id", null).order("fy", { ascending: false }).limit(500);
    const fys = [...new Set(((data ?? []) as { fy: string }[]).map((x) => x.fy))];
    return (
      <div>
        <PageHeader title="Fee years and instalments"><Link href="/fees/structures" className={btnGhost}>Fee heads and structures</Link></PageHeader>
        <Section title="Copy a year to the next year" desc="Copies every fee structure with its heads, amounts and instalments. Structures already in the new year are not changed.">
          {fys.length ? (
            <ActionForm action={copyYearFy} className="grid gap-3 sm:grid-cols-5">
              <div><label className={labelCls} htmlFor="y-from">From</label><select required id="y-from" name="from" className={inputCls}>{fys.map((y) => <option key={y} value={y}>{y}</option>)}</select></div>
              <div><label className={labelCls} htmlFor="y-to">To</label><input id="y-to" name="to" className={inputCls} placeholder="2027-28" required /></div>
              <div><label className={labelCls} htmlFor="y-rise">Rise, percent</label><input id="y-rise" name="rise" inputMode="decimal" defaultValue="0" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="y-round">Round to</label><select required id="y-round" name="round" className={inputCls}><option value="1">1 rupee</option><option value="10">10 rupees</option><option value="100">100 rupees</option></select></div>
              <div className="flex items-end"><Submit className={btnPrimary} pending="Copying">Copy</Submit></div>
            </ActionForm>
          ) : <Empty>No structures yet. Add them under Fee heads and structures.</Empty>}
        </Section>
      </div>
    );
  }

  const campus = campuses.find((c) => c.id === id(sp.campus)) ?? campuses[0];
  const year = campus.years.find((y) => y.id === id(sp.year)) ?? campus.years.find((y) => y.current) ?? campus.years[0] ?? null;
  const he = campus.higher_ed;
  const head = (
    <form className="mb-4 flex flex-wrap items-center gap-2">
      {campuses.length > 1 && (
        <select name="campus" defaultValue={campus.id} aria-label="Campus" className={`${inputBase} w-auto`}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      )}
      <select name="year" defaultValue={year?.id ?? ""} aria-label="Academic year" className={`${inputBase} w-auto`}>{campus.years.map((y) => <option key={y.id} value={y.id}>Year {y.name}</option>)}</select>
      <button className={btnGhost}>Show</button>
    </form>
  );
  if (!year) {
    return <div><PageHeader title="Fee years and instalments" />{head}<Section><Empty>This campus has no academic year in CampusTwin yet.</Empty></Section></div>;
  }

  const [planR, stR, allR] = await Promise.all([
    l.from("fee_year_plan").select("id, fee_year_plan_instalment(no, label, due_date, percent)").eq("org_id", org.id).eq("campus_school_id", campus.id).eq("academic_year_id", year.id).maybeSingle(),
    l.from("fee_structure").select("id, name, campus_class_id, fee_structure_line!fee_structure_line_org_id_structure_id_fkey(amount)").eq("org_id", org.id).eq("campus_school_id", campus.id).eq("academic_year_id", year.id),
    l.from("fee_structure").select("academic_year_id").eq("org_id", org.id).eq("campus_school_id", campus.id).neq("academic_year_id", year.id).limit(1000),
  ]);
  const plan = ((planR.data?.fee_year_plan_instalment ?? []) as PlanRow[]).sort((a, b) => a.no - b.no);
  const total = plan.reduce((s, r) => s + Number(r.percent), 0);
  const structs = (stR.data ?? []) as St[];
  const byClass = new Map(structs.map((s) => [s.campus_class_id, s]));
  const withStructures = new Set(((allR.data ?? []) as { academic_year_id: number }[]).map((x) => x.academic_year_id));
  const fromYears = campus.years.filter((y) => withStructures.has(y.id));
  const blanks = Math.min(24, Math.max(plan.length + 2, 4));
  const rows: (PlanRow | null)[] = Array.from({ length: blanks }, (_, i) => plan[i] ?? null);
  const missing = campus.classes.filter((c) => !byClass.has(c.id));
  const hidden = <><input type="hidden" name="campus" value={campus.id} /><input type="hidden" name="year" value={year.id} /></>;

  return (
    <div>
      <PageHeader title="Fee years and instalments"><Link href="/fees/structures" className={btnGhost}>Fee heads</Link></PageHeader>
      {head}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Instalment plan" desc={`Every ${classWord(he).toLowerCase()}'s structure for ${year.name} follows this plan. An instalment already billed keeps its share.`}>
          <ActionForm action={setYearPlan} className="grid gap-2">
            {hidden}
            <div className="grid grid-cols-[minmax(0,1fr)_150px_90px] gap-2 text-[12.5px] font-medium text-cx-text-2"><span>Instalment</span><span>Due</span><span>Share %</span></div>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_150px_90px] gap-2">
                <input name={`label_${i}`} defaultValue={r?.label ?? ""} aria-label={`Instalment ${i + 1} name`} className={inputCls} />
                <input type="date" name={`due_${i}`} defaultValue={r?.due_date ?? ""} aria-label={`Instalment ${i + 1} due`} className={inputCls} />
                <input name={`pct_${i}`} inputMode="decimal" defaultValue={r ? String(Number(r.percent)) : ""} aria-label={`Instalment ${i + 1} share`} className={`${inputCls} text-right tabular-nums`} />
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Submit className={btnPrimary} pending="Saving">Save plan</Submit>
              {plan.length > 0 && <span className={`text-[13px] ${total === 100 ? "text-cx-muted" : "text-cx-bad"}`}>Total {total}%</span>}
            </div>
          </ActionForm>
          {!readOnly && (
            <ActionForm action={presetYearPlan} className="mt-4 flex flex-wrap items-end gap-2">
              {hidden}
              <div><label className={labelCls} htmlFor="pp">Fill in a usual plan</label>
                <select required id="pp" name="preset" className={`${inputBase} w-auto`}>
                  {he && <option value="semesters">By semester</option>}
                  <option value="annual">Once a year</option><option value="terms2">Two terms</option><option value="terms3">Three terms</option>
                  <option value="quarters">Quarterly</option><option value="months">Monthly</option>
                </select></div>
              <Submit className={btnGhost} pending="Filling">Fill in</Submit>
            </ActionForm>
          )}
        </Section>

        <Section title={he ? "Batches" : "Classes"} flush>
          {campus.classes.length > 0 ? <ActionForm action={addCampusStructures}>
            {hidden}
            <Table head={[{ label: "" }, { label: classWord(he) }, ...(he ? [{ label: "Programme" }] : []), { label: "Structure" }, { label: "Yearly", right: true }]}>
              {campus.classes.map((c) => {
                const s = byClass.get(c.id);
                const yearly = s ? s.fee_structure_line.reduce((a, x) => a + Number(x.amount), 0) : 0;
                return (
                  <tr key={c.id}>
                    <td className={td}>{!s && <input type="checkbox" name="cls" value={c.id} defaultChecked aria-label={`Make a structure for ${c.name}`} />}</td>
                    <td className={`${td} whitespace-nowrap`}>{c.name}</td>
                    {he && <td className={td}>{c.programme ? `${c.programme}${c.year_no ? `, year ${c.year_no}` : ""}` : ""}</td>}
                    <td className={td}>{s ? <Link href={`/fees/structures/${s.id}`} className={linkCls}>{s.name}</Link> : <span className="text-cx-muted">None yet</span>}</td>
                    <td className={`${td} text-right tabular-nums`}>{s ? amt(yearly) : ""}</td>
                  </tr>
                );
              })}
            </Table>
            {missing.length > 0 && <div className="border-t border-cx-line p-4"><Submit className={btnPrimary} pending="Making">Make structures for the ticked</Submit></div>}
          </ActionForm> : <Empty>No {classWord(he).toLowerCase()}es in CampusTwin yet.</Empty>}
        </Section>
      </div>

      {fromYears.length > 0 && (
        <div className="mt-4">
          <Section title="Copy from another year" desc={`Structures, heads and amounts of that year are copied to ${year.name} for ${classWord(he).toLowerCase()}es that have none yet; the plan too, when ${year.name} has none, with its dates moved to this year.`}>
            <ActionForm action={copyYear} className="grid gap-3 sm:grid-cols-4">
              {hidden}
              <div><label className={labelCls} htmlFor="c-from">From</label><select required id="c-from" name="from" className={inputCls}>{fromYears.map((y) => <option key={y.id} value={y.id}>{y.name} (starts {fmtDate(y.start)})</option>)}</select></div>
              <div><label className={labelCls} htmlFor="c-rise">Rise, percent</label><input id="c-rise" name="rise" inputMode="decimal" defaultValue="0" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="c-round">Round to</label><select required id="c-round" name="round" className={inputCls}><option value="1">1 rupee</option><option value="10">10 rupees</option><option value="100">100 rupees</option></select></div>
              <div className="flex items-end"><Submit className={btnPrimary} pending="Copying">Copy</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
