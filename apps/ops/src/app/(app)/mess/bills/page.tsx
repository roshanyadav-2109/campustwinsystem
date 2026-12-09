/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { messScope, MEAL_LABEL, monthLabel, monthStart, nextMonth, prevMonth, rupees } from "@/lib/mess/data";
import { todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, inputBase, btnPrimary, btnGhost, Status, kpiStrip, Kpi } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelBill, closeMonth, postBills } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Mess bills" };

type B = { id: number; student_id: number; name: string; admission_no: string; meals: number; rebate_days: number; guest_amount: number; amount: number;
  detail: any; status: string; fee_invoice_id: number | null; invoice_status: string | null; paid: number | null; cancel_reason: string | null };

// Monthly bills: close the month (draft bills from the plans, meals, passes and guests), check them, then post them to
// Fees (one invoice per student with a "Mess" line). Posting is once per student and month. fee_invoice_id is the CampusTwin bill
// id: a fees.fee_invoice, or, for a school whose fees moved to Eternity Finance, the ct_bill_id of the Finance charge (0866); its
// status and the amount paid come from either side through mess_bills.
export default async function Bills({ searchParams }: { searchParams: Promise<{ m?: string; month?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Bills" /><NoMess /></>;
  const cur = monthStart(todayIST());
  const month = sp.month && /^\d{4}-\d{2}-01$/.test(sp.month) && sp.month <= cur ? sp.month : prevMonth(cur);
  const { data } = await s.ldb.rpc("mess_bills", { p_mess: s.mess.unit_id, p_month: month });
  const rows = (data ?? []) as B[];
  const drafts = rows.filter((r) => r.status === "draft");
  const posted = rows.filter((r) => r.status === "posted");
  const sum = (l: B[]) => l.reduce((n, r) => n + Number(r.amount), 0);
  const head = s.isHead;
  return (
    <>
      <PageHeader title="Bills" sub={`${monthLabel(month)}. Close the month after it ends; posted bills appear in each family's Fees in CampusTwin.`}>
        <Link href={`/mess/bills${s.qs}&month=${prevMonth(month)}`} className={btnGhost}>Previous month</Link>
        {month < cur && <Link href={`/mess/bills${s.qs}&month=${nextMonth(month)}`} className={btnGhost}>Next month</Link>}
      </PageHeader>
      <MessFrame s={s} at="/bills" />
      <div className={kpiStrip}>
        <Kpi label="Draft" value={drafts.length} sub={rupees(sum(drafts))} />
        <Kpi label="Posted to Fees" value={posted.length} sub={rupees(sum(posted))} />
        <Kpi label="Paid so far" value={rupees(posted.reduce((n, r) => n + Number(r.paid ?? 0), 0))} />
      </div>
      {head && (
        <div className="mb-4 flex flex-wrap gap-2">
          <ActionForm action={closeMonth}><Hidden name="mess" value={s.mess.unit_id} /><Hidden name="month" value={month} />
            <Submit className={btnGhost} pending="Working">{drafts.length ? "Make the drafts again" : "Close the month (make drafts)"}</Submit></ActionForm>
          {drafts.length > 0 && month < cur && <ActionForm action={postBills}><Hidden name="mess" value={s.mess.unit_id} /><Hidden name="month" value={month} />
            <Submit className={btnPrimary} pending="Posting">Post {drafts.length} bills to Fees</Submit></ActionForm>}
          {month === cur && <p className="self-center text-[12.5px] text-cx-bad">This month has not ended: drafts are a preview up to today, and bills are posted after the month ends.</p>}
        </div>
      )}
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Student" }, { label: "Meals" }, { label: "Away days", right: true }, { label: "Guests", right: true }, { label: "Amount", right: true }, { label: "Status" }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="font-medium text-cx-text">{r.name}</span><span className="block text-[12.5px] text-cx-muted">{r.admission_no}</span></td>
                <td className={`${td} text-[12.5px]`}>{r.meals} {r.detail?.meals ? <span className="text-cx-muted">({Object.entries(r.detail.meals as Record<string, number>).map(([k, v]) => `${MEAL_LABEL[k] ?? k} ${v}`).join(", ")})</span> : null}</td>
                <td className={`${td} text-right tabular-nums`}>{r.detail?.away_days || ""}{r.rebate_days ? " (rebate)" : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{Number(r.guest_amount) ? rupees(r.guest_amount) : ""}</td>
                <td className={`${td} text-right tabular-nums font-medium text-cx-text`}>{rupees(r.amount)}</td>
                <td className={td}>
                  <Status tone={r.status === "posted" ? (r.invoice_status === "paid" ? "ok" : "warn") : r.status === "draft" ? "off" : "bad"}>
                    {r.status === "posted" ? (r.invoice_status === "paid" ? "Paid" : r.invoice_status === "part" ? "Part paid" : r.fee_invoice_id ? "In Fees" : "Nothing to pay") : r.status === "draft" ? "Draft" : "Cancelled"}
                  </Status>
                  {r.cancel_reason && <span className="block text-[12px] text-cx-muted">{r.cancel_reason}</span>}
                </td>
                <td className={`${td} text-right`}>
                  {head && r.status !== "cancelled" && !Number(r.paid) && (
                    <details><summary className="cursor-pointer text-[13px] text-cx-muted">Cancel</summary>
                      <ActionForm action={cancelBill} className="mt-1.5 flex gap-1.5"><Hidden name="id" value={r.id} />
                        <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Why <input name="reason" required maxLength={200} placeholder="Why" aria-label="Why" className={`${inputBase} w-36`} /></label><Submit className={btnGhost} pending="Saving">Cancel bill</Submit></ActionForm></details>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{head ? "No bills for this month yet. Close the month to make the drafts." : "No bills for this month yet."}</Empty>}
      </Section>
    </>
  );
}
