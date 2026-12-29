import { amt, fmtDate, inr } from "@/lib/format";
import { Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { updatePayer, transferPayer, markLeft, reactivatePayer, settleLeft } from "../../last-actions";

type P = { id: number; name: string; admission_no: string; class_key: string | null; section: string | null; category: string | null; guardian_name: string | null; phone: string | null; email: string | null; status: string; left_on: string | null; left_reason: string | null };
type St = { id: number; name: string; fy: string; class_key: string };
type Tr = { id: number; effective: string; from_class: string | null; to_class: string | null; prorate: boolean; fraction: number | null; cancelled_amount: number; billed_amount: number; credit_not_paid: number; reason: string };
type Summary = { due: number; advance: number; deposits: number } | null;

// Edit, move to another structure mid-year, mark as left and settle (0341d). The database refuses what the role may not do; this only decides what to show.
export function PayerLastSections({ p, structures, accts, books, summary, transfers, today, billed, fromCampus = false }: { books: boolean; p: P; structures: St[]; accts: { id: number; code: string; name: string }[]; summary: Summary; transfers: Tr[]; today: string; billed: boolean; fromCampus?: boolean }) {
  const left = p.status === "left";
  return (
    <div className="mt-4 space-y-4">
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Edit details" desc={fromCampus ? "Name, admission number, class and section come from CampusTwin." : billed ? "Class and course cannot be edited once fees are billed; use the move below." : undefined}>
          <ActionForm action={updatePayer} className="grid gap-2 md:grid-cols-2">
            <input type="hidden" name="payer_id" value={p.id} />
            <div><label className={labelCls} htmlFor="e-name">Name</label><input id="e-name" name="name" defaultValue={p.name} required readOnly={fromCampus} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-adm">Admission number</label><input id="e-adm" name="admission_no" defaultValue={p.admission_no} required readOnly={fromCampus} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-cls">Class or course</label><input id="e-cls" name="class_key" defaultValue={p.class_key ?? ""} readOnly={billed || fromCampus} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-sec">Section</label><input id="e-sec" name="section" defaultValue={p.section ?? ""} readOnly={fromCampus} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-cat">Category</label><input id="e-cat" name="category" defaultValue={p.category ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-gd">Guardian</label><input id="e-gd" name="guardian_name" defaultValue={p.guardian_name ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-ph">Phone</label><input id="e-ph" name="phone" defaultValue={p.phone ?? ""} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="e-em">Email</label><input id="e-em" name="email" type="email" defaultValue={p.email ?? ""} className={inputCls} /></div>
            <div className="md:col-span-2"><Submit className={btnPrimary} pending="Saving">Save details</Submit></div>
          </ActionForm>
        </Section>

        {!left && (
          <Section title="Move to another class or structure" desc="Unpaid later instalments of the old structure are cancelled and the new structure is billed from the date below. For the term that is running, only the difference is charged, for the days left in it. A move needs a second person's approval.">
            <ActionForm action={transferPayer} reset className="grid gap-2">
              <input type="hidden" name="payer_id" value={p.id} />
              <div><label className={labelCls} htmlFor="t-st">New fee structure</label>
                <select id="t-st" name="structure_id" required className={inputCls}><option value="">Choose</option>{structures.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.fy}, {s.class_key})</option>)}</select></div>
              <div><label className={labelCls} htmlFor="t-on">Effective from</label><input id="t-on" name="effective" type="date" defaultValue={today} required className={inputCls} /></div>
              <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="prorate" defaultChecked />Charge the running term pro-rata (days left in the term)</label>
              <input name="reason" placeholder="Reason" required className={inputCls} />
              <div><Submit className={btnPrimary} pending="Moving">Move</Submit></div>
            </ActionForm>
          </Section>
        )}
        {!left && (
          <Section title="Mark as left" desc="No more fees are billed. Unpaid instalments that are not yet due are cancelled. Dues, advance and deposits are then settled below.">
            <ActionForm action={markLeft} className="grid gap-2">
              <input type="hidden" name="payer_id" value={p.id} />
              <div><label className={labelCls} htmlFor="l-on">Last day</label><input id="l-on" name="left_on" type="date" defaultValue={today} required className={inputCls} /></div>
              <input name="reason" placeholder="Reason" required className={inputCls} />
              <div><Submit className={btnGhost} pending="Saving">Mark as left</Submit></div>
            </ActionForm>
          </Section>
        )}
      </div>

      {left && (
        <Section title="Clear the balance" desc={`Left on ${p.left_on ? fmtDate(p.left_on) : ""}${p.left_reason ? `: ${p.left_reason}` : ""}. Each step may wait for a second person; when it is approved, press the same step again.`}>
          {summary && (
            <p className="mb-3 text-[13.5px] text-cx-text-2">Still due {inr(summary.due)}. Advance held {inr(summary.advance)}. Deposits held {inr(summary.deposits)}.</p>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            <ActionForm action={settleLeft} className="grid content-start gap-2">
              <input type="hidden" name="payer_id" value={p.id} /><input type="hidden" name="action" value="apply_advance" />
              <p className="text-[13px] font-medium text-cx-text">1. Use the advance against the dues</p>
              <div><Submit className={btnGhost} pending="Applying">Apply advance</Submit></div>
            </ActionForm>
            <ActionForm action={settleLeft} className="grid content-start gap-2">
              <input type="hidden" name="payer_id" value={p.id} /><input type="hidden" name="action" value="waive_dues" />
              <p className="text-[13px] font-medium text-cx-text">2. Remove what is still due</p>
              <input name="reason" placeholder="Reason" defaultValue="Payer left" className={inputCls} />
              <div><Submit className={btnGhost} pending="Sending">Remove dues</Submit></div>
            </ActionForm>
            <ActionForm action={settleLeft} className="grid content-start gap-2">
              <input type="hidden" name="payer_id" value={p.id} /><input type="hidden" name="action" value="refund" />
              <p className="text-[13px] font-medium text-cx-text">3. Refund advance and deposits</p>
              {books && <select name="account_id" aria-label="Paid from" className={inputCls} required><option value="">Paid from</option>{accts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>}
              <input name="reason" placeholder="Reason" defaultValue="Payer left" className={inputCls} />
              <div><Submit className={btnGhost} pending="Sending">Refund</Submit></div>
            </ActionForm>
          </div>
          <ActionForm action={reactivatePayer} className="mt-3"><input type="hidden" name="payer_id" value={p.id} /><Submit className={btnGhost} pending="Saving">Mark as active again</Submit></ActionForm>
        </Section>
      )}

      <Section flush title="Moves between structures">
        {transfers.length ? (
          <Table head={[{ label: "From" }, { label: "Class" }, { label: "Part of the year" }, { label: "Cancelled", right: true }, { label: "Billed", right: true }, { label: "Reason" }]}>
            {transfers.map((t) => (
              <tr key={t.id}><td className={td}>{fmtDate(t.effective)}</td><td className={td}>{t.from_class ?? ""} to {t.to_class ?? ""}</td><td className={td}>{t.prorate ? `${Math.round(Number(t.fraction ?? 1) * 1000) / 10}% of the term` : "No"}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(t.cancelled_amount)}</td><td className={`${td} text-right tabular-nums`}>{amt(t.billed_amount)}</td><td className={td}>{t.reason}{Number(t.credit_not_paid) > 0 ? ` (cheaper by ${amt(t.credit_not_paid)}: not paid back)` : ""}</td></tr>
            ))}
          </Table>
        ) : <Empty>No moves.</Empty>}
      </Section>
    </div>
  );
}
