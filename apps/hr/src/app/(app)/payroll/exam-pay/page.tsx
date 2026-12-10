import Link from "next/link";
import { loose } from "@/lib/loose";
import { requirePayView, canManagePay, inr, monthLabel } from "@/lib/payroll";
import { fmtDate, todayIST } from "@/lib/format";
import { DUTIES, DUTY_LABEL, STATE } from "@/lib/exam-pay";
import { PageHeader, Section, Table, td, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveExamPay, approveExamPay, unapproveExamPay, markExamPayPaid } from "./actions";

export const metadata = { title: "Exam duty pay" };
export const dynamic = "force-dynamic";

type Settings = { mode: "payroll" | "separate"; rates: Record<string, number>; link_on: boolean; finance_on: boolean; next_month: string; can_manage: boolean };
type Batch = { id: number; campus_name: string; session_name: string; first_paper: string | null; last_paper: string | null; received_at: string; people: number;
  unmatched: number; pending: number; approved: number; in_payroll: number; paid: number; amount_approved: number; amount_paid: number };
type Item = { id: number; employee_id: number | null; person_name: string; person_code: string | null; duty_type: string; duty_label: string; qty: number; latest_qty: number;
  rate: number | null; amount: number | null; state: string; pay_month: string | null; paid_on: string | null; reference: string | null; is_me: boolean };

// Exam duty pay (0934): CampusTwin's exam cell sends the duties of each exam; Payroll sets the rates, approves and pays them.
export default async function ExamPay({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const ctx = await requirePayView();
  const sp = await searchParams;
  const db = loose(ctx.db);
  const batchId = /^\d+$/.test(sp.b ?? "") ? Number(sp.b) : null;
  const [{ data: st }, { data: bs }, items] = await Promise.all([
    db.rpc("exam_pay_settings", { p_org: ctx.org.id }),
    db.rpc("exam_pay_batches", { p_org: ctx.org.id }),
    batchId ? db.rpc("exam_pay_items", { p_org: ctx.org.id, p_batch: batchId }) : Promise.resolve({ data: [] }),
  ]);
  const s = (st ?? { mode: "payroll", rates: {}, link_on: false, finance_on: false, next_month: todayIST().slice(0, 8) + "01", can_manage: false }) as Settings;
  const batches = (bs ?? []) as Batch[];
  const rows = ((items.data ?? []) as Item[]);
  const batch = batches.find((b) => b.id === batchId) ?? null;
  const manage = canManagePay(ctx) && s.can_manage && !ctx.readOnly;
  const toPay = rows.filter((r) => r.state === "approved" && !r.pay_month);
  const toPayTotal = toPay.reduce((a, r) => a + Number(r.amount ?? 0), 0);

  return (
    <div className="max-w-[1100px] space-y-5">
      <PageHeader title="Exam duty pay" sub="Duties come from the exam cell in CampusTwin once an exam is over." />

      {!s.link_on && !batches.length && (
        <Section title="Not switched on">
          <p className="text-[13.5px] text-cx-text-2">Switch on &quot;Exam duties to HR pay&quot; in Settings, Linked products, and link each campus to this organisation in Campus links. The exam cell then sends its duties here.</p>
        </Section>
      )}

      <Section title="Rates and payment" desc={manage ? "One rate per duty. Leave a rate blank if you do not pay for that duty." : undefined}>
        {manage ? (
          <ActionForm action={saveExamPay} className="space-y-4">
            <div className="max-w-[520px]">
              <label htmlFor="ep-mode" className={labelCls}>Paid</label>
              <select required id="ep-mode" name="mode" defaultValue={s.mode} className={inputCls}>
                <option value="payroll">With the next payroll run (next open month: {monthLabel(s.next_month)})</option>
                <option value="separate">As a separate payout</option>
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {DUTIES.map((d) => (
                <div key={d}>
                  <label htmlFor={`ep-${d}`} className={labelCls}>{DUTY_LABEL[d]} (Rs)</label>
                  <input id={`ep-${d}`} name={`rate_${d}`} inputMode="decimal" defaultValue={s.rates[d] ?? ""} className={inputCls} />
                </div>
              ))}
            </div>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        ) : (
          <div className="grid gap-2 text-[13.5px] sm:grid-cols-3">
            <p className="sm:col-span-3 text-cx-text-2">{s.mode === "payroll" ? "Paid with the next payroll run." : "Paid as a separate payout."}</p>
            {DUTIES.map((d) => <p key={d} className="text-cx-text-2">{DUTY_LABEL[d]}: <span className="tabular-nums text-cx-text">{s.rates[d] != null ? inr(s.rates[d]) : "not paid"}</span></p>)}
          </div>
        )}
      </Section>

      <Section title="Exams" flush>
        {batches.length ? (
          <Table head={[{ label: "Exam" }, { label: "Campus" }, { label: "Last paper" }, { label: "Staff", right: true }, { label: "To approve", right: true }, { label: "Approved (Rs)", right: true }, { label: "Paid (Rs)", right: true }]}>
            {batches.map((b) => (
              <tr key={b.id} className={b.id === batchId ? "bg-cx-raised" : ""}>
                <td className={td}><Link href={`?b=${b.id}`} className={linkCls}>{b.session_name}</Link></td>
                <td className={td}>{b.campus_name}</td>
                <td className={td}>{fmtDate(b.last_paper)}</td>
                <td className={`${td} text-right tabular-nums`}>{b.people}</td>
                <td className={`${td} text-right tabular-nums`}>{b.pending + b.unmatched}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(b.amount_approved)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(b.amount_paid)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No exam duties yet.</Empty>}
      </Section>

      {batch && (
        <Section title={`${batch.session_name}, ${batch.campus_name}`} desc={`Received ${fmtDate(batch.received_at.slice(0, 10))}. Counts come from the exam cell; ask them to send again if one is wrong.`} flush>
          <ActionForm action={approveExamPay} id="ep-approve">
            <Table head={[{ label: "" }, { label: "Person" }, { label: "Duty" }, { label: "Count", right: true }, { label: "Rate", right: true }, { label: "Amount (Rs)", right: true }, { label: "Status" }, { label: "" }]}>
              {rows.map((r) => {
                const tone = STATE[r.state] ?? { label: r.state, tone: "off" as const };
                const canApprove = manage && r.state === "pending" && !r.is_me;
                const canUndo = manage && r.state === "approved" && !r.is_me;
                return (
                  <tr key={r.id}>
                    <td className={td}>{canApprove && <input type="checkbox" name="item" value={r.id} defaultChecked aria-label={`Approve ${r.person_name}, ${r.duty_label}`} />}</td>
                    <td className={td}>{r.person_name} <span className="text-cx-faint">{r.person_code}</span></td>
                    <td className={td}>{r.duty_label}</td>
                    <td className={`${td} text-right tabular-nums`}>{Number(r.qty)}{Number(r.latest_qty) !== Number(r.qty) && <p className="text-[12px] text-cx-warn">Exam cell now says {Number(r.latest_qty)}</p>}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.rate != null ? inr(r.rate) : ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{r.amount != null ? inr(r.amount) : ""}</td>
                    <td className={td}><Status tone={tone.tone}>{tone.label}</Status>
                      {r.pay_month && r.state !== "paid" && <p className="text-[12px] text-cx-faint">Payroll {monthLabel(r.pay_month)}</p>}
                      {r.paid_on && <p className="text-[12px] text-cx-faint">{fmtDate(r.paid_on)}{r.reference ? `, ${r.reference}` : ""}</p>}</td>
                    <td className={`${td} text-right`}>{canUndo && <button type="submit" form={`ep-undo-${r.id}`} className={btnQuiet}>Undo</button>}</td>
                  </tr>
                );
              })}
            </Table>
            {manage && rows.some((r) => r.state === "pending" && !r.is_me) && (
              <div className="border-t border-cx-line px-5 py-3">
                <Submit className={btnPrimary} pending="Approving">Approve ticked lines</Submit>
                <span className="ml-3 text-[13px] text-cx-muted">{s.mode === "payroll" ? `They go into payroll for ${monthLabel(s.next_month)} as Exam duty pay.` : "Then record the payout below once paid."}</span>
              </div>
            )}
          </ActionForm>
          {rows.some((r) => r.state === "unmatched") && (
            <p className="border-t border-cx-line px-5 py-3 text-[13px] text-cx-bad">Some people are not matched to an employee. Link them in Employees (CampusTwin staff); they can be approved after that.</p>
          )}
          {manage && rows.filter((r) => r.state === "approved" && !r.is_me).map((r) => (
            <ActionForm key={r.id} action={unapproveExamPay} id={`ep-undo-${r.id}`} className="px-5"><input type="hidden" name="item" value={r.id} /></ActionForm>
          ))}
          {manage && toPay.length > 0 && (
            <div className="border-t border-cx-line px-5 py-4">
              <ActionForm action={markExamPayPaid} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="batch" value={batch.id} />
                <div><label htmlFor="ep-on" className={labelCls}>Paid on</label><input required id="ep-on" type="date" name="paid_on" max={todayIST()} defaultValue={todayIST()} className={inputCls} /></div>
                <div><label htmlFor="ep-ref" className={labelCls}>Reference</label><input id="ep-ref" name="ref" maxLength={80} placeholder="UTR or voucher" className={inputCls} /></div>
                <Submit className={btnGhost} pending="Recording">Record payout of Rs {inr(toPayTotal)}</Submit>
              </ActionForm>
              <p className="mt-2 text-[12.5px] text-cx-muted">{s.finance_on ? "Finance gets the entry through Payroll into Finance." : "Payroll into Finance is off: enter it in your books yourself."} No tax is deducted on a separate payout.</p>
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
