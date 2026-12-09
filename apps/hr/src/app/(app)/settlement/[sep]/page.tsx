import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { inr } from "@/lib/payroll";
import { FF_STATUS } from "@/lib/flow";
import { PageHeader, Section, Status, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addFfLine, approveFf, calculateFf, markFfPaid, removeFfLine, sendBackFf, submitFf } from "../actions";

export const metadata = { title: "Final settlement" };
export const dynamic = "force-dynamic";

type Line = { id: number; kind: string; code: string; label: string; amount: number; taxable: boolean; source: string };
type Ff = {
  id: number; status: string; last_wage: number | null; bonus_pct: number | null; warnings: { level: string; text: string }[]; tax: { annual_tax: number; taxable_income: number; tds: number; already_deducted: number } | null;
  total_earning: number; total_deduction: number; net: number; lines: Line[]; can_edit: boolean; can_approve: boolean;
};

export default async function Settlement({ params }: { params: Promise<{ sep: string }> }) {
  const { sep } = await params;
  if (!/^\d+$/.test(sep)) notFound();
  const ctx = await getCtx();
  if (!ctx.canSeePay) redirect("/home");
  const db = loose(ctx.db);
  const { data: s } = await db.rpc("separation_get", { p_sep: Number(sep) });
  if (!s) notFound();
  const manage = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  const { data: ff } = s.ff_id ? await db.rpc("ff_get", { p_ff: s.ff_id }) : { data: null };
  const f = ff as Ff | null;

  return (
    <div className="max-w-[900px] space-y-5">
      <PageHeader title={`Final settlement: ${s.employee}`} sub={`${s.code} · last working day ${s.last_working_day ? fmtDate(s.last_working_day) : "not set"}`}>
        <Link href={`/exits/${s.id}`} className="text-[13px] font-medium text-cx-link hover:underline">Separation</Link>
        {f && <Link href={`/print/settlement/${f.id}`} className={btnGhost}>Print statement</Link>}
      </PageHeader>

      {s.status !== "completed" ? (
        <Section><p className="text-[13.5px] text-cx-muted">The settlement is prepared after the person has left. Complete the separation first.</p></Section>
      ) : !f ? (
        <Section title="Prepare the settlement" desc="Leave encashment, gratuity, claims, notice recovery, loan balance and clearance recoveries are worked out from the records. The salary for the last month is paid by payroll, not here.">
          {manage ? (
            <ActionForm action={calculateFf} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="sep" value={s.id} />
              <div><label className={labelCls}>Last drawn wage for gratuity (Rs a month)</label><input name="last_wage" inputMode="decimal" className={inputCls} /></div>
              <div><label className={labelCls}>Bonus for the year (% , leave empty for none)</label><input name="bonus_pct" inputMode="decimal" className={inputCls} /></div>
              <div className="flex items-end"><Submit className={btnPrimary} pending="Calculating">Calculate</Submit></div>
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-muted">Payroll or the HR Head prepares it.</p>}
        </Section>
      ) : (
        <>
          {f.warnings.length > 0 && (
            <ul className="space-y-1 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13px] text-cx-text-2">
              {f.warnings.map((w, i) => <li key={i} className={w.level === "warn" ? "text-cx-warn" : ""}>{w.text}</li>)}
            </ul>
          )}
          <Section title={`Net Rs ${inr(f.net)}${f.net < 0 ? " (recoverable from the employee)" : ""}`} right={<Status tone={f.status === "approved" || f.status === "paid" ? "ok" : "warn"}>{FF_STATUS[f.status] ?? f.status}</Status>} flush>
            <Table head={[{ label: "Item" }, { label: "Earning", right: true }, { label: "Deduction", right: true }, { label: "" }]}>
              {f.lines.map((l) => (
                <tr key={l.id}>
                  <td className={td}>{l.label}{l.kind === "earning" && l.taxable ? <span className="ml-2 text-[11.5px] text-cx-faint">taxable</span> : null}</td>
                  <td className={`${td} text-right tabular-nums`}>{l.kind === "earning" ? inr(l.amount) : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{l.kind === "deduction" ? inr(l.amount) : ""}</td>
                  <td className={`${td} text-right`}>{f.can_edit && manage && l.source === "manual" && <ActionForm action={removeFfLine}><input type="hidden" name="line" value={l.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}</td>
                </tr>
              ))}
              <tr className="font-semibold"><td className={td}>Total</td><td className={`${td} text-right tabular-nums`}>{inr(f.total_earning)}</td><td className={`${td} text-right tabular-nums`}>{inr(f.total_deduction)}</td><td className={td} /></tr>
            </Table>
            {f.tax && <p className="border-t border-cx-line px-5 py-3 text-[12.5px] text-cx-muted">Income tax for the year on all income so far: Rs {inr(f.tax.annual_tax)} on taxable income of Rs {inr(f.tax.taxable_income)}, of which Rs {inr(f.tax.already_deducted)} was already deducted. The tax on this settlement is not added to Form 130 or Form 138 data by this screen.</p>}
          </Section>

          {f.can_edit && manage && (
            <div className="grid gap-5 lg:grid-cols-2">
              <Section title="Calculate again" desc="After clearance, loans, leave or claims change.">
                <ActionForm action={calculateFf} className="grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="sep" value={s.id} />
                  <div><label className={labelCls}>Last drawn wage (Rs)</label><input name="last_wage" inputMode="decimal" defaultValue={f.last_wage ?? ""} className={inputCls} /></div>
                  <div><label className={labelCls}>Bonus (%)</label><input name="bonus_pct" inputMode="decimal" defaultValue={f.bonus_pct ?? ""} className={inputCls} /></div>
                  <div><Submit className={btnGhost} pending="Calculating">Calculate again</Submit></div>
                </ActionForm>
              </Section>
              <Section title="Add a line" desc="For example salary that payroll will not pay, a notice-pay payment, or a recovery.">
                <ActionForm action={addFfLine} className="grid gap-3 sm:grid-cols-2" reset>
                  <input type="hidden" name="ff" value={f.id} />
                  <div><label className={labelCls}>Kind</label><select required name="kind" className={inputCls}><option value="earning">Addition</option><option value="deduction">Deduction</option></select></div>
                  <div><label className={labelCls}>Amount (Rs)</label><input required name="amount" inputMode="decimal" className={inputCls} /></div>
                  <div className="sm:col-span-2"><label className={labelCls}>Description</label><input required name="label" minLength={2} maxLength={200} className={inputCls} /></div>
                  <div className="sm:col-span-2"><label className={labelCls}>Why</label><input required name="reason" minLength={3} maxLength={200} className={inputCls} /></div>
                  <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="taxable" /> Taxable (additions only)</label>
                  <div><Submit className={btnGhost} pending="Adding">Add</Submit></div>
                </ActionForm>
              </Section>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {f.status === "draft" && manage && <ActionForm action={submitFf}><input type="hidden" name="ff" value={f.id} /><Submit className={btnPrimary} pending="Submitting">Submit for approval</Submit></ActionForm>}
            {f.status === "submitted" && f.can_approve && <ActionForm action={approveFf}><input type="hidden" name="ff" value={f.id} /><Submit className={btnPrimary} pending="Approving">Approve</Submit></ActionForm>}
            {f.status === "submitted" && ctx.isHrHead && (
              <ActionForm action={sendBackFf} className="flex items-center gap-2"><input type="hidden" name="ff" value={f.id} /><input name="note" placeholder="Why" aria-label="Why" maxLength={500} className={inputCls + " !w-56"} /><Submit className={btnDanger} pending="Working">Send back</Submit></ActionForm>
            )}
            {f.status === "approved" && manage && (
              <ActionForm action={markFfPaid} className="flex items-center gap-2"><input type="hidden" name="ff" value={f.id} /><input name="ref" placeholder="Payment reference" aria-label="Payment reference" maxLength={100} className={inputCls + " !w-56"} /><Submit className={btnPrimary} pending="Saving">Mark paid</Submit></ActionForm>
            )}
            {f.status === "submitted" && !f.can_approve && <p className="text-[12.5px] text-cx-muted">A different HR Head from the people who prepared and submitted it approves it.</p>}
          </div>
        </>
      )}
    </div>
  );
}
