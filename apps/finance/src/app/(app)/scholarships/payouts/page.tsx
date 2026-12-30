import { Who } from "@/components/who";
import { scholarCtx, loadDesk, type Application } from "@/lib/scholarships";
import { loose } from "@/lib/loose";
import { todayIST, amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/remember";
import { disburse } from "../actions";

export const metadata = { title: "Scholarship payouts" };
// 0863: a sponsor's share of a fee bill (a scholarship paid by the sponsor straight to the institution)
const SPONSOR_STEP: Record<string, string> = { expected: "expected", claimed: "claimed", received: "received", rejected: "rejected" };
type Bill = { kind: string; id: number; title: string; balance: number };

function Pay({ a, left, bills, accounts, booksOn }: { a: Application; left: number; bills: Bill[]; accounts: { id: number; code: string; name: string }[]; booksOn: boolean }) {
  return (
    <ActionForm action={disburse} reset className="grid gap-2 sm:grid-cols-6">
      <input type="hidden" name="application_id" value={a.id} />
      <div><label className={labelCls} htmlFor={`m-${a.id}`}>How</label>
        <select required id={`m-${a.id}`} name="mode" className={inputCls}><option value="fee_credit">Take off a fee bill</option><option value="paid_out">Paid by bank</option></select></div>
      <RequireWhen field="mode" values={["fee_credit"]}><label className={labelCls} htmlFor={`b-${a.id}`}>Fee bill</label>
        <select id={`b-${a.id}`} name="bill_id" data-req className={inputCls}><option value="">{bills.length ? "Choose" : "No open bill"}</option>{bills.map((b) => <option key={b.id} value={b.id}>{b.title}, due {amt(b.balance)}</option>)}</select></RequireWhen>
      <div><label className={labelCls} htmlFor={`a-${a.id}`}>Amount</label><input id={`a-${a.id}`} name="amount" inputMode="decimal" defaultValue={left} className={inputCls} required /></div>
      <div><label className={labelCls} htmlFor={`r-${a.id}`}>Bank reference</label><input id={`r-${a.id}`} name="reference" maxLength={80} className={inputCls} placeholder="UTR or cheque no" /></div>
      <RequireWhen field="mode" values={["paid_out"]}><label className={labelCls} htmlFor={`d-${a.id}`}>Paid on</label><input id={`d-${a.id}`} type="date" name="paid_on" data-req defaultValue={todayIST()} max={todayIST()} className={inputCls} /></RequireWhen>
      {booksOn && (
        <div><label className={labelCls} htmlFor={`k-${a.id}`}>Paid from</label>
          <select id={`k-${a.id}`} name="account_id" className={inputCls}><option value="">Choose</option>{accounts.map((x) => <option key={x.id} value={x.id}>{x.code} {x.name}</option>)}</select></div>
      )}
      <div className="sm:col-span-5"><label className={labelCls} htmlFor={`n-${a.id}`}>Note</label><input id={`n-${a.id}`} name="note" maxLength={300} className={inputCls} /></div>
      <div className="flex items-end"><Submit className={btnPrimary} pending="Saving">Record</Submit></div>
    </ActionForm>
  );
}

export default async function Payouts() {
  const ctx = await scholarCtx("all");
  const desk = await loadDesk(ctx);
  const l = loose(ctx.db);
  const due = desk.applications.filter((a) => a.status === "approved" && (a.awarded ?? 0) - a.paid > 0.004);
  const canPay = ctx.caps.setup;
  const shown = canPay ? due.slice(0, 40) : [];
  const [billLists, accts] = await Promise.all([
    Promise.all(shown.map((a) => l.rpc("scholarship_open_bills", { p_org: ctx.org.id, p_application: a.id }))),
    ctx.booksOn && canPay ? ctx.db.from("account").select("id, code, name").eq("org_id", ctx.org.id).eq("is_group", false).eq("active", true).in("account_type", ["bank", "cash"]).order("code") : Promise.resolve({ data: [] }),
  ]);
  const accounts = (accts.data ?? []) as { id: number; code: string; name: string }[];
  return (
    <div>
      <PageHeader title="Money given" sub={ctx.booksOn ? "Taken off a fee bill, or paid by bank. A bank payout is recorded to your books." : "Taken off a fee bill, or paid by bank with the reference. Accounting is not switched on, so nothing is recorded to books."} />
      <Section title="To pay" desc="Approved awards with something left. Never more than the award." flush={!canPay}>
        {due.length ? (
          canPay ? (
            <ul className="divide-y divide-cx-line">
              {shown.map((a, i) => (
                <li key={a.id} className="px-5 py-4">
                  <div className="mb-2"><Who id={a.payerId ?? a.admissionNo} name={a.name} size={36} /></div>
                  <p className="mb-2 text-[14px]">{a.admissionNo && `Admission no ${a.admissionNo}. `}{a.schemeName}: awarded {amt(a.awarded)}, paid {amt(a.paid)}, left {amt((a.awarded ?? 0) - a.paid)}</p>
                  <Pay a={a} left={Math.round(((a.awarded ?? 0) - a.paid) * 100) / 100} bills={(billLists[i].data ?? []) as Bill[]} accounts={accounts} booksOn={ctx.booksOn} />
                </li>
              ))}
            </ul>
          ) : (
            <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Scholarship" }, { label: "Awarded", right: true }, { label: "Paid", right: true }]}>
              {due.map((a) => <tr key={a.id}><td className={td}><Who id={a.payerId ?? a.admissionNo} name={a.name} /></td><td className={tdHide}>{a.admissionNo}</td><td className={td}>{a.schemeName}</td><td className={`${td} text-right tabular-nums`}>{amt(a.awarded)}</td><td className={`${td} text-right tabular-nums`}>{amt(a.paid)}</td></tr>)}
            </Table>
          )
        ) : <Empty>Nothing to pay.</Empty>}
      </Section>
      <div className="mt-4">
        <Section title="Paid" flush>
          {desk.payouts.length ? (
            <Table head={[{ label: "Date" }, { label: "Student" }, { label: "Scholarship" }, { label: "How" }, { label: "Amount", right: true }]}>
              {desk.payouts.slice(0, 300).map((p) => (
                <tr key={p.id}><td className={td}>{fmtDate((p.paidOn ?? p.createdAt).slice(0, 10))}</td><td className={td}>{p.applicant} <span className="text-cx-faint">{p.admissionNo}</span></td><td className={td}>{p.schemeName}</td>
                  <td className={td}>{p.mode === "fee_credit" ? "Taken off a fee bill" : p.mode === "sponsor" ? `Sponsor pays the fee bill, ${SPONSOR_STEP[p.sponsorStatus ?? ""] ?? p.sponsorStatus}${p.claimRef ? `, claim ${p.claimRef}` : ""}` : `Paid by bank, ref ${p.reference}`}{p.booked ? ", in the books" : ""}</td><td className={`${td} text-right tabular-nums`}>{amt(p.amount)}</td></tr>
              ))}
            </Table>
          ) : <Empty>No payout yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
