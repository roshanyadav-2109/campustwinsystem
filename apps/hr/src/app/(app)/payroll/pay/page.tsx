import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayView, canManagePay, inr, monthLabel } from "@/lib/payroll";
import { todayIST, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { assignPay, addOneTime, removeOneTime, holdSalary, releaseSalary, setLop } from "../actions";

export const metadata = { title: "Salaries" };
export const dynamic = "force-dynamic";

type Person = { employee_id: number; code: string; full_name: string; department: string | null; structure: string | null; effective_from: string | null; monthly_gross: number | null; has_pay: boolean };
type Rev = { pay_id: number; effective_from: string; structure: string; monthly_gross: number | null; scale: string | null; level: number | null; cell: number | null; note: string | null;
  lines: { code: string; name: string; kind: string; amount: number }[]; wage: { pct: number; ok: boolean } };
type Extras = {
  one_time: { id: number; employee: string; code: string; month: string; component: string; qty: number; unit_amount: number; amount: number; run_id: number | null }[];
  holds: { id: number; employee: string; code: string; from_month: string; reason: string; released_on: string | null }[];
  lop: { employee: string; code: string; month: string; lop_days: number; reason: string }[];
};

export default async function Pay({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const ctx = await requirePayView();
  const manage = canManagePay(ctx);
  const db = loose(ctx.db);
  const e = (await searchParams).e;
  const open = e && /^\d+$/.test(e) ? Number(e) : null;
  const [people, extras, structs, comps, scales, hist] = await Promise.all([
    db.rpc("pay_people", { p_org: ctx.org.id }),
    db.rpc("pay_extras", { p_org: ctx.org.id }),
    db.from("pay_structure").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    db.from("pay_component").select("id, code, name, kind").eq("org_id", ctx.org.id).eq("active", true).order("sort"),
    db.from("pay_scale").select("id, name").eq("org_id", ctx.org.id).order("name"),
    open ? db.rpc("pay_history", { p_employee: open }) : Promise.resolve({ data: [] }),
  ]);
  const list = (people.data ?? []) as Person[];
  const ex = (extras.data ?? { one_time: [], holds: [], lop: [] }) as Extras;
  const ss = (structs.data ?? []) as { id: number; name: string }[];
  const cs = (comps.data ?? []) as { id: number; code: string; name: string; kind: string }[];
  const sc = (scales.data ?? []) as { id: number; name: string }[];
  const revs = (hist.data ?? []) as Rev[];
  const today = todayIST();
  const thisMonth = today.slice(0, 7);
  const who = list.find((p) => p.employee_id === open);

  return (
    <div className="space-y-4">
      <PageHeader title="Salaries" sub="Each change is a dated revision. A revision dated before a month already paid adds arrears to the next run.">
        <Link href="/payroll" className={btnGhost}>Payroll</Link>
        {manage && <Link href="/payroll/setup" className={btnGhost}>Setup</Link>}
      </PageHeader>

      {open && (
        <Section title={`Pay history${who ? `, ${who.full_name}` : ""}`} flush>
          {revs.length ? (
            <div className="divide-y divide-cx-line">
              {revs.map((r) => (
                <div key={r.pay_id} className="px-5 py-3 text-[13.5px]">
                  <p className="font-medium text-cx-text">From {fmtDate(r.effective_from)}, {r.structure}{r.monthly_gross ? `, gross ${inr(r.monthly_gross)}` : ""}{r.level ? `, ${r.scale} level ${r.level} cell ${r.cell}` : ""}</p>
                  <p className="text-cx-text-2">{r.lines.map((l) => `${l.code} ${inr(l.amount)}`).join(", ")}</p>
                  {!r.wage.ok && <p className="text-[12.5px] text-cx-warn">Basic and DA are {r.wage.pct}% of pay, below the labour-code wage test: the difference counts as wages.</p>}
                  {r.note && <p className="text-[12.5px] text-cx-muted">{r.note}</p>}
                </div>
              ))}
            </div>
          ) : <Empty>No salary on record.</Empty>}
        </Section>
      )}

      {manage && (
        <Section title="Assign or revise pay" desc="You cannot change your own pay. Use the effective date for back-dated revisions.">
          <ActionForm action={assignPay} reset className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <div><label htmlFor="a-emp" className={labelCls}>Employee</label>
                <select id="a-emp" name="employee" required defaultValue={open ?? ""} className={inputCls}><option value="">Choose</option>{list.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.full_name} ({p.code})</option>)}</select></div>
              <div><label htmlFor="a-from" className={labelCls}>Effective from</label><input id="a-from" name="from" type="date" required className={inputCls} /></div>
              <div><label htmlFor="a-st" className={labelCls}>Structure</label>
                <select id="a-st" name="structure" required className={inputCls}><option value="">Choose</option>{ss.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <div><label htmlFor="a-gross" className={labelCls}>Monthly gross</label><input id="a-gross" name="gross" type="number" step="0.01" min="0" className={inputCls} /></div>
              <div><label htmlFor="a-scale" className={labelCls}>Pay scale (aided)</label>
                <select id="a-scale" name="scale" className={inputCls}><option value="">None</option>{sc.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <div><label htmlFor="a-level" className={labelCls}>Level</label><input id="a-level" name="level" type="number" min="1" className={inputCls} /></div>
              <div><label htmlFor="a-cell" className={labelCls}>Cell</label><input id="a-cell" name="cell" type="number" min="1" className={inputCls} /></div>
              <div><label htmlFor="a-ctc" className={labelCls}>Annual cost to employer (for the record)</label><input id="a-ctc" name="ctc" type="number" step="0.01" min="0" className={inputCls} /></div>
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr]">
              {[0, 1, 2].map((i) => (
                <div key={i} className="contents">
                  <select name="ov_component" aria-label={`Own amount ${i + 1} component`} className={inputCls} defaultValue=""><option value="">{i === 0 ? "Own amount for a component (optional)" : "(none)"}</option>{cs.map((c) => <option key={c.id} value={c.id}>{c.code}, {c.name}</option>)}</select>
                  <input name="ov_amount" type="number" step="0.01" min="0" placeholder="Amount" aria-label={`Own amount ${i + 1}`} className={inputCls} />
                  <span />
                </div>
              ))}
            </div>
            <div><label htmlFor="a-note" className={labelCls}>Note</label><input id="a-note" name="note" maxLength={300} className={inputCls} /></div>
            <Submit className={btnGhost} pending="Saving">Save pay</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="Current pay" flush>
        {list.length ? (
          <Table head={[{ label: "Person" }, { label: "Department" }, { label: "Structure" }, { label: "From" }, { label: "Monthly gross", right: true }, { label: "" }]}>
            {list.map((p) => (
              <tr key={p.employee_id}>
                <td className={td}><span className="font-medium text-cx-text">{p.full_name}</span> <span className="text-cx-faint">{p.code}</span></td>
                <td className={td}>{p.department ?? ""}</td>
                <td className={td}>{p.has_pay ? p.structure : <span className="text-cx-warn">No salary</span>}</td>
                <td className={td}>{p.effective_from ? fmtDate(p.effective_from) : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(p.monthly_gross)}</td>
                <td className={`${td} text-right`}><Link href={`/payroll/pay?e=${p.employee_id}`} className="font-medium text-cx-link hover:underline">History</Link></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No employees.</Empty>}
      </Section>

      {manage && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <Section title="One-time pay" desc="Bonus, extra lecture, guest lecture count times rate. Paid in the run for that month.">
            <ActionForm action={addOneTime} reset className="space-y-2">
              <select name="employee" required aria-label="Employee" className={inputCls} defaultValue=""><option value="">Employee</option>{list.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.full_name}</option>)}</select>
              <select name="component" required aria-label="Component" className={inputCls} defaultValue=""><option value="">Component</option>{cs.map((c) => <option key={c.id} value={c.id}>{c.code}, {c.name}</option>)}</select>
              <div className="grid grid-cols-3 gap-2">
                <input name="month" type="month" required defaultValue={thisMonth} aria-label="Month" className={inputCls} />
                <input name="qty" type="number" step="0.01" min="0.01" defaultValue={1} aria-label="Quantity" className={inputCls} />
                <input name="unit" type="number" step="0.01" min="0" required placeholder="Rate" aria-label="Rate or amount" className={inputCls} />
              </div>
              <input name="note" maxLength={200} placeholder="Note" aria-label="Note" className={inputCls} />
              <Submit className={btnGhost} pending="Adding">Add</Submit>
            </ActionForm>
            <ul className="mt-3 space-y-1 text-[13px]">
              {ex.one_time.slice(0, 15).map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2">
                  <span>{o.employee}, {o.component}, {monthLabel(o.month)}: {inr(o.amount)}{o.run_id ? " (in a run)" : ""}</span>
                  {!o.run_id && <ActionForm action={removeOneTime}><input type="hidden" name="id" value={o.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Hold salary" desc="The payslip is still made; the person is left out of the bank file until released.">
            <ActionForm action={holdSalary} reset className="space-y-2">
              <select name="employee" required aria-label="Employee" className={inputCls} defaultValue=""><option value="">Employee</option>{list.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.full_name}</option>)}</select>
              <input name="month" type="month" required defaultValue={thisMonth} aria-label="From month" className={inputCls} />
              <input name="reason" required maxLength={300} placeholder="Reason" aria-label="Reason" className={inputCls} />
              <Submit className={btnGhost} pending="Saving">Hold</Submit>
            </ActionForm>
            <ul className="mt-3 space-y-1 text-[13px]">
              {ex.holds.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2">
                  <span>{h.employee} from {monthLabel(h.from_month)}: {h.reason}{h.released_on ? ` (released ${fmtDate(h.released_on)})` : ""}</span>
                  {!h.released_on && <ActionForm action={releaseSalary}><input type="hidden" name="id" value={h.id} /><Submit className={btnQuiet} pending="Releasing">Release</Submit></ActionForm>}
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Loss of pay by hand" desc="Replaces the attendance figure for one person and month. Leave the days empty to clear it.">
            <ActionForm action={setLop} reset className="space-y-2">
              <select name="employee" required aria-label="Employee" className={inputCls} defaultValue=""><option value="">Employee</option>{list.map((p) => <option key={p.employee_id} value={p.employee_id}>{p.full_name}</option>)}</select>
              <div className="grid grid-cols-2 gap-2">
                <input name="month" type="month" required defaultValue={thisMonth} aria-label="Month" className={inputCls} />
                <input name="days" type="number" step="0.5" min="0" max="31" placeholder="Days" aria-label="Loss of pay days" className={inputCls} />
              </div>
              <input name="reason" maxLength={300} placeholder="Reason" aria-label="Reason" className={inputCls} />
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </ActionForm>
            <ul className="mt-3 space-y-1 text-[13px]">
              {ex.lop.map((l, i) => <li key={i}>{l.employee}, {monthLabel(l.month)}: {l.lop_days} days ({l.reason})</li>)}
            </ul>
          </Section>
        </div>
      )}
    </div>
  );
}
