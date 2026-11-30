import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayManage, inr, FREQ } from "@/lib/payroll";
import { fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveSetting, decideWageRule, saveComponent, saveStructure, addScale, saveMatrix, addDa, seedDefaults, saveStructureFrequency } from "../actions";

export const metadata = { title: "Payroll setup" };
export const dynamic = "force-dynamic";

type Comp = { id: number; code: string; name: string; kind: string; role: string | null; taxable: boolean; pf_wage: boolean; esi_wage: boolean; code_wage: boolean; prorate: boolean; active: boolean };
type Struct = { id: number; name: string; description: string | null; pay_frequency: string };
type Line = { structure_id: number; component_id: number; calc: string; percent_of: string | null; value: number };
type Scale = { id: number; name: string };
type Da = { id: number; scale_id: number; effective_from: string; percent: number; note: string | null };
type Setting = { days_basis: string; attendance_mode: string; wage_floor_percent: number; encash_divisor: number; arrears_months: number; debit_bank: string | null; debit_account: string | null; payslip_note: string | null; early_calc_day: number | null };

const CALC: Record<string, string> = { fixed: "Fixed amount", percent: "Percent of", balance: "Balance of gross", matrix: "From pay matrix", da: "From DA table" };
const BASE: Record<string, string> = { basic: "basic", basic_da: "basic + DA", gross: "gross" };
const ROLE: Record<string, string> = { basic: "Basic", da: "DA", retaining: "Retaining allowance", hra: "House rent allowance", nps_er: "Employer NPS" };

export default async function Setup() {
  const ctx = await requirePayManage();
  const db = loose(ctx.db);
  const wr = await db.from("wage_rule_change").select("id, percent, requested_at, requested_by, status, decided_at").eq("org_id", ctx.org.id).order("id", { ascending: false }).limit(6);
  const wageRows = (wr.data ?? []) as { id: number; percent: number; requested_at: string; requested_by: string; status: string; decided_at: string | null }[];
  const pendingWage = wageRows.filter((w) => w.status === "pending");
  const decidedWage = wageRows.filter((w) => w.status !== "pending").slice(0, 3);
  const canDecideWage = ctx.isHrHead || ctx.isOwner;
  const [s, c, st, ln, sc, da, mx] = await Promise.all([
    db.from("payroll_setting").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    db.from("pay_component").select("*").eq("org_id", ctx.org.id).order("sort").order("code"),
    db.from("pay_structure").select("id, name, description, pay_frequency").eq("org_id", ctx.org.id).order("name"),
    db.from("structure_line").select("structure_id, component_id, calc, percent_of, value").eq("org_id", ctx.org.id).order("sort"),
    db.from("pay_scale").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("da_rate").select("id, scale_id, effective_from, percent, note").eq("org_id", ctx.org.id).order("effective_from", { ascending: false }),
    db.from("pay_matrix").select("scale_id, basic_level, basic_cell, effective_from, amount").eq("org_id", ctx.org.id).order("effective_from", { ascending: false }).order("basic_level").order("basic_cell"),
  ]);
  const set: Setting = s.data ?? { days_basis: "calendar", attendance_mode: "attendance", wage_floor_percent: 50, encash_divisor: 30, arrears_months: 12, debit_bank: null, debit_account: null, payslip_note: null, early_calc_day: null };
  const comps = (c.data ?? []) as Comp[];
  const structs = (st.data ?? []) as Struct[];
  const lines = (ln.data ?? []) as Line[];
  const scales = (sc.data ?? []) as Scale[];
  const das = (da.data ?? []) as Da[];
  const matrix = (mx.data ?? []) as { scale_id: number; basic_level: number; basic_cell: number; effective_from: string; amount: number }[];
  const cname = new Map(comps.map((x) => [x.id, x.code]));
  const slots = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="space-y-4">
      <PageHeader title="Payroll setup" sub="Components, salary structures, settings, and the aided pay matrix with its DA table.">
        <Link href="/payroll" className={btnGhost}>Payroll</Link>
        <Link href="/payroll/pay" className={btnGhost}>Salaries</Link>
      </PageHeader>

      {comps.length === 0 && (
        <Section title="Start here" desc="Add the usual components (basic, DA, HRA, conveyance, special allowance, bonus, advance recovery) and three example structures. You can change or add to them.">
          <ActionForm action={seedDefaults}><Submit className={btnPrimary} pending="Adding">Add standard setup</Submit></ActionForm>
        </Section>
      )}

      {(pendingWage.length > 0 || decidedWage.length > 0) && (
        <Section title={pendingWage.length > 0 ? "Wage rule change waiting" : "Wage rule changes"} desc="The share of pay that counts as wages changes only when a second person approves it.">
          {pendingWage.map((w) => {
            const mine = w.requested_by === ctx.userId;
            return (
              <ActionForm key={w.id} action={decideWageRule} className="flex flex-wrap items-center gap-3 text-[13.5px]">
                <input type="hidden" name="id" value={w.id} />
                <span>Change to {Number(w.percent)} percent, asked {fmtDate(w.requested_at.slice(0, 10))}{mine ? " by you" : ""}. Now {set.wage_floor_percent} percent.</span>
                {mine ? <span className="text-cx-muted">Waiting for the HR Head or the account owner (not the person who asked) to approve.</span>
                  : canDecideWage ? (<><button name="approve" value="yes" className={btnPrimary}>Approve</button><button name="approve" value="no" className={btnGhost}>Turn down</button></>)
                  : <span className="text-cx-muted">Waiting for the HR Head or the account owner to approve.</span>}
              </ActionForm>
            );
          })}
          {decidedWage.length > 0 && (
            <ul className={`${pendingWage.length ? "mt-3 " : ""}space-y-1 text-[13px] text-cx-text-2`}>
              {decidedWage.map((w) => <li key={w.id}>{Number(w.percent)} percent, asked {fmtDate(w.requested_at.slice(0, 10))}: {w.status === "approved" ? "approved" : "turned down"}{w.decided_at ? ` on ${fmtDate(w.decided_at.slice(0, 10))}` : ""}</li>)}
            </ul>
          )}
        </Section>
      )}
      <Section title="Settings">
        <ActionForm action={saveSetting} className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="s-basis" className={labelCls}>Pay days in a month</label>
            <select id="s-basis" name="days_basis" defaultValue={set.days_basis} className={inputCls}><option value="calendar">Calendar days of the month</option><option value="30">Always 30</option></select></div>
          <div><label htmlFor="s-att" className={labelCls}>Loss of pay comes from</label>
            <select id="s-att" name="attendance_mode" defaultValue={set.attendance_mode} className={inputCls}><option value="attendance">Attendance (unmarked days count as absent)</option><option value="leave_only">Approved unpaid leave only</option></select></div>
          <div><label htmlFor="s-floor" className={labelCls}>Wage test, percent of pay</label>
            <input id="s-floor" name="wage_floor_percent" type="number" step="0.01" min="0" max="100" defaultValue={set.wage_floor_percent} className={inputCls} /></div>
          <div><label htmlFor="s-early" className={labelCls}>Calculate early from day (15 to 28, empty = after the month ends)</label>
            <input id="s-early" name="early_calc_day" type="number" min="15" max="28" defaultValue={set.early_calc_day ?? ""} className={inputCls} /></div>
          <div><label htmlFor="s-enc" className={labelCls}>Leave encashment divisor</label>
            <input id="s-enc" name="encash_divisor" type="number" min="20" max="31" defaultValue={set.encash_divisor} className={inputCls} /></div>
          <div><label htmlFor="s-arr" className={labelCls}>Arrears looked back (months)</label>
            <input id="s-arr" name="arrears_months" type="number" min="0" max="36" defaultValue={set.arrears_months} className={inputCls} /></div>
          <div><label htmlFor="s-bank" className={labelCls}>Debit bank</label>
            <input id="s-bank" name="debit_bank" defaultValue={set.debit_bank ?? ""} maxLength={100} className={inputCls} /></div>
          <div><label htmlFor="s-acc" className={labelCls}>Debit account number</label>
            <input id="s-acc" name="debit_account" defaultValue={set.debit_account ?? ""} maxLength={30} className={inputCls} /></div>
          <div className="sm:col-span-2"><label htmlFor="s-note" className={labelCls}>Note printed on payslips</label>
            <input id="s-note" name="payslip_note" defaultValue={set.payslip_note ?? ""} maxLength={300} className={inputCls} /></div>
          <div className="sm:col-span-3"><Submit className={btnGhost} pending="Saving">Save settings</Submit></div>
        </ActionForm>
      </Section>

      <Section title="Components" desc="Earnings and deductions. PF, ESI, professional tax and income tax are added by the statutory module, not set up here." flush>
        {comps.length ? (
          <Table head={[{ label: "Code" }, { label: "Name" }, { label: "Kind" }, { label: "Counts as" }, { label: "Flags" }]}>
            {comps.map((x) => (
              <tr key={x.id}>
                <td className={td}><span className="font-medium text-cx-text">{x.code}</span></td>
                <td className={td}>{x.name}</td>
                <td className={td}>{x.kind === "earning" ? "Earning" : "Deduction"}</td>
                <td className={td}>{x.role ? ROLE[x.role] : ""}</td>
                <td className={td}>{[x.taxable && "taxable", x.pf_wage && "PF wage", x.esi_wage && "ESI wage", x.code_wage && "code wage", !x.prorate && "not prorated"].filter(Boolean).join(", ")}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No components yet.</Empty>}
        <div className="border-t border-cx-line p-5">
          <ActionForm action={saveComponent} reset className="grid gap-3 sm:grid-cols-4">
            <div><label htmlFor="c-code" className={labelCls}>Code</label><input id="c-code" name="code" required pattern="[A-Za-z][A-Za-z0-9_]{0,19}" maxLength={20} className={inputCls} /></div>
            <div><label htmlFor="c-name" className={labelCls}>Name</label><input id="c-name" name="name" required maxLength={80} className={inputCls} /></div>
            <div><label htmlFor="c-kind" className={labelCls}>Kind</label><select id="c-kind" name="kind" className={inputCls}><option value="earning">Earning</option><option value="deduction">Deduction</option></select></div>
            <div><label htmlFor="c-role" className={labelCls}>Counts as</label>
              <select id="c-role" name="role" className={inputCls}><option value="">Ordinary</option><option value="basic">Basic</option><option value="da">DA</option><option value="retaining">Retaining allowance</option><option value="hra">House rent allowance</option><option value="nps_er">Employer NPS contribution</option></select></div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] sm:col-span-3">
              <label className="flex items-center gap-1.5"><input type="checkbox" name="taxable" defaultChecked />Taxable</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" name="pf_wage" />Part of PF wage</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" name="esi_wage" />Part of ESI wage</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" name="code_wage" />Counts as wages (labour codes)</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" name="prorate" defaultChecked />Reduced for loss of pay and part months</label>
            </div>
            <div><Submit className={btnGhost} pending="Saving">Add component</Submit></div>
          </ActionForm>
        </div>
      </Section>

      <Section title="Salary structures" desc="A template: how a person's gross is split. A structure that people are paid by cannot be edited: add a new one and assign it from a date." flush>
        {structs.length ? (
          <div className="divide-y divide-cx-line">
            {structs.map((x) => (
              <div key={x.id} className="px-5 py-3">
                <p className="font-medium text-cx-text">{x.name}</p>
                {x.description && <p className="text-[12.5px] text-cx-muted">{x.description}</p>}
                <ActionForm action={saveStructureFrequency} className="mt-1 flex items-center gap-2">
                  <input type="hidden" name="structure" value={x.id} />
                  <label htmlFor={`sf-${x.id}`} className="text-[12.5px] text-cx-muted">Paid</label>
                  <select id={`sf-${x.id}`} name="frequency" defaultValue={x.pay_frequency} className={inputCls}>
                    {Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <Submit className={btnGhost} pending="Saving">Save</Submit>
                </ActionForm>
                <p className="mt-1 text-[13px] text-cx-text-2">
                  {lines.filter((l) => l.structure_id === x.id).map((l) => `${cname.get(l.component_id) ?? "?"}: ${l.calc === "percent" ? `${l.value}% of ${BASE[l.percent_of ?? ""] ?? ""}` : l.calc === "fixed" ? inr(l.value) : CALC[l.calc]}`).join("; ") || "No fixed lines"}
                </p>
              </div>
            ))}
          </div>
        ) : <Empty>No structures yet.</Empty>}
        <div className="border-t border-cx-line p-5">
          <ActionForm action={saveStructure} reset className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="st-name" className={labelCls}>Name of new structure</label><input id="st-name" name="name" required maxLength={80} className={inputCls} /></div>
              <div><label htmlFor="st-desc" className={labelCls}>Description</label><input id="st-desc" name="description" maxLength={300} className={inputCls} /></div>
            </div>
            {slots.map((i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1.2fr_1.2fr_1fr_0.8fr]">
                <select name="component" aria-label={`Line ${i + 1} component`} className={inputCls} defaultValue=""><option value="">{i === 0 ? "Component" : "(none)"}</option>{comps.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.code}, {x.name}</option>)}</select>
                <select name="calc" aria-label={`Line ${i + 1} how`} className={inputCls} defaultValue="fixed">{Object.entries(CALC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <select name="percent_of" aria-label={`Line ${i + 1} percent of`} className={inputCls} defaultValue="basic">{Object.entries(BASE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <input name="value" type="number" step="0.01" min="0" placeholder="Amount or %" aria-label={`Line ${i + 1} value`} className={inputCls} />
              </div>
            ))}
            <Submit className={btnGhost} pending="Saving">Save structure</Submit>
          </ActionForm>
        </div>
      </Section>

      <Section title="Aided pay matrix and DA" desc="Levels and cells from a date, and the DA percent from a date. A new commission is new rows with a new date; earlier months already paid get arrears automatically." flush>
        <div className="space-y-4 p-5">
          <ActionForm action={addScale} reset className="flex items-end gap-2">
            <div><label htmlFor="sc-name" className={labelCls}>New pay scale</label><input id="sc-name" name="name" required maxLength={80} placeholder="7th CPC, your state" className={inputCls} /></div>
            <Submit className={btnGhost} pending="Adding">Add scale</Submit>
          </ActionForm>
          {scales.map((x) => (
            <div key={x.id} className="rounded-[10px] border border-cx-line p-4">
              <p className="font-medium text-cx-text">{x.name}</p>
              <p className="mt-1 text-[13px] text-cx-text-2">DA: {das.filter((d) => d.scale_id === x.id).map((d) => `${d.percent}% from ${fmtDate(d.effective_from)}`).join("; ") || "none yet"}</p>
              <p className="mt-1 text-[13px] text-cx-text-2">Matrix: {matrix.filter((m) => m.scale_id === x.id).slice(0, 12).map((m) => `L${m.basic_level}/${m.basic_cell} ${inr(m.amount)} (${fmtDate(m.effective_from)})`).join("; ") || "no rows yet"}</p>
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <ActionForm action={addDa} reset className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="scale" value={x.id} />
                  <div><label htmlFor={`da-from-${x.id}`} className={labelCls}>DA from</label><input id={`da-from-${x.id}`} name="from" type="date" required className={inputCls} /></div>
                  <div><label htmlFor={`da-pct-${x.id}`} className={labelCls}>Percent</label><input id={`da-pct-${x.id}`} name="percent" type="number" step="0.01" min="0" required className={`${inputCls} w-24`} /></div>
                  <Submit className={btnGhost} pending="Adding">Add DA rate</Submit>
                </ActionForm>
                <ActionForm action={saveMatrix} reset className="space-y-2">
                  <input type="hidden" name="scale" value={x.id} />
                  <div><label htmlFor={`mx-from-${x.id}`} className={labelCls}>Matrix applies from</label><input id={`mx-from-${x.id}`} name="from" type="date" required className={inputCls} /></div>
                  <div><label htmlFor={`mx-rows-${x.id}`} className={labelCls}>One line per cell: level, cell, amount</label>
                    <textarea id={`mx-rows-${x.id}`} name="rows" rows={4} placeholder={"10, 1, 56100\n10, 2, 57800"} className={inputCls} /></div>
                  <Submit className={btnGhost} pending="Saving">Save matrix rows</Submit>
                </ActionForm>
              </div>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
