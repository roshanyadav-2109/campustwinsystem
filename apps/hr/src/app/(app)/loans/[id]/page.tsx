import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";
import { inr, monthLabel } from "@/lib/payroll";
import { INSTALMENT_STATE, LOAN_STATUS } from "@/lib/flow";
import { PageHeader, Section, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { cancelLoan, forecloseLoan, rejectLoan, rescheduleLoan, sanctionLoan } from "../actions";

export const metadata = { title: "Loan" };
export const dynamic = "force-dynamic";

type Inst = { seq: number; due_month: string; opening: number; principal: number; interest: number; emi: number; state: string; perquisite: number | null };
type Loan = {
  id: number; employee: string; code: string; kind: string; principal: number; annual_rate: number; tenure: number; method: string; emi: number | null; start_month: string | null;
  perquisite: boolean; benchmark_rate: number | null; reason: string | null; status: string; disbursed_on: string | null; note: string | null; foreclosed_on: string | null;
  foreclosure_amount: number | null; own: boolean; recovered_principal: number; outstanding_principal: number; due_now: { total: number; in_run: number } | null; schedule: Inst[];
};

export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const { data } = await loose(ctx.db).rpc("loan_get", { p_loan: Number(id) });
  if (!data) notFound();
  const l = data as Loan;
  const manage = (ctx.roles.includes("payroll") || ctx.roles.includes("hr_head")) && !l.own;
  const today = todayIST();
  const month = today.slice(0, 7);
  const word = l.kind === "advance" ? "Salary advance" : "Loan";

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title={`${word} #${l.id}`} sub={`${l.employee} (${l.code}) · ${LOAN_STATUS[l.status] ?? l.status}`}>
        <Link href="/loans" className="text-[13px] font-medium text-cx-link hover:underline">All loans</Link>
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Amount" value={`Rs ${inr(l.principal)}`} sub={l.kind === "loan" ? `${l.annual_rate}% a year, ${l.method === "flat" ? "flat" : "reducing balance"}` : "No interest"} />
        <Kpi label="Instalment" value={l.emi ? `Rs ${inr(l.emi)}` : "Not set"} sub={`${l.tenure} months${l.start_month ? ` from ${monthLabel(l.start_month)}` : ""}`} />
        <Kpi label="Recovered" value={`Rs ${inr(l.recovered_principal)}`} sub="principal, in approved payroll runs" />
        <Kpi label="Still to recover" value={`Rs ${inr(l.outstanding_principal)}`} sub="principal" />
      </div>
      {l.perquisite && <p className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13px] text-cx-text-2">This loan costs the employee less than the benchmark rate ({l.benchmark_rate}% a year), so the difference is a taxable perquisite. The monthly figure is in the last column of the schedule. It is shown for the tax record; it is not added to the income tax deducted in payroll.</p>}
      {l.reason && <p className="text-[13px] text-cx-muted">Reason: {l.reason}</p>}

      {l.status === "requested" && manage && (
        <Section title="Sanction" desc="The instalments become deductions in the payroll runs from the first month.">
          <ActionForm action={sanctionLoan} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="id" value={l.id} />
            {l.kind === "loan" && <div><label className={labelCls}>Interest (% a year)</label><input name="rate" inputMode="decimal" defaultValue={0} className={inputCls} /></div>}
            {l.kind === "loan" && <div><label className={labelCls}>Method</label><select required name="method" className={inputCls}><option value="reducing">Reducing balance</option><option value="flat">Flat</option></select></div>}
            <div><label className={labelCls}>Instalments</label><input name="tenure" inputMode="numeric" defaultValue={l.tenure} className={inputCls} /></div>
            <div><label className={labelCls}>First deduction</label><input required name="start" type="month" defaultValue={month} className={inputCls} /></div>
            <div><label className={labelCls}>Paid to the employee on</label><input name="disbursed" type="date" defaultValue={today} className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls}>Note</label><input name="note" maxLength={300} className={inputCls} /></div>
            <div className="flex items-end"><Submit className={btnPrimary} pending="Sanctioning">Sanction</Submit></div>
          </ActionForm>
          <ActionForm action={rejectLoan} className="mt-4 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={l.id} />
            <div className="min-w-[240px] flex-1"><label className={labelCls}>Refuse, with a reason</label><input name="note" required minLength={3} maxLength={300} className={inputCls} /></div>
            <Submit className={btnDanger} pending="Working">Refuse</Submit>
          </ActionForm>
        </Section>
      )}
      {l.status === "requested" && l.own && (
        <ActionForm action={cancelLoan}><input type="hidden" name="id" value={l.id} /><Submit className={btnGhost} pending="Cancelling">Cancel my request</Submit></ActionForm>
      )}

      {l.schedule.length > 0 && (
        <Section title="Recovery schedule" flush>
          <Table head={[{ label: "No." }, { label: "Month" }, { label: "Opening", right: true }, { label: "Principal", right: true }, { label: "Interest", right: true }, { label: "Instalment", right: true }, { label: "State" }, ...(l.perquisite ? [{ label: "Perquisite", right: true }] : [])]}>
            {l.schedule.map((s) => (
              <tr key={s.seq} className={s.state === "cancelled" ? "opacity-50" : ""}>
                <td className={td}>{s.seq}</td><td className={td}>{monthLabel(s.due_month)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(s.opening)}</td><td className={`${td} text-right tabular-nums`}>{inr(s.principal)}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(s.interest)}</td><td className={`${td} text-right tabular-nums`}>{inr(s.emi)}</td>
                <td className={td}>{INSTALMENT_STATE[s.state] ?? s.state}</td>
                {l.perquisite && <td className={`${td} text-right tabular-nums`}>{s.perquisite === null ? "" : inr(s.perquisite)}</td>}
              </tr>
            ))}
          </Table>
        </Section>
      )}
      {l.status === "foreclosed" && <p className="text-[13px] text-cx-text-2">Foreclosed on {l.foreclosed_on}: Rs {inr(l.foreclosure_amount)} {l.note ? `· ${l.note}` : ""}</p>}

      {l.status === "active" && manage && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Reschedule" desc="Spreads what is left over a new number of instalments.">
            <ActionForm action={rescheduleLoan} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={l.id} />
              <div><label className={labelCls}>Instalments</label><input name="tenure" inputMode="numeric" className={inputCls} /></div>
              <div><label className={labelCls}>First deduction</label><input required name="start" type="month" defaultValue={month} min={month} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Note</label><input name="note" maxLength={300} className={inputCls} /></div>
              <div><Submit className={btnGhost} pending="Working">Reschedule</Submit></div>
            </ActionForm>
          </Section>
          <Section title="Foreclose" desc={l.due_now ? `To clear it today: Rs ${inr(l.due_now.total)} (instalments due with interest, plus the principal still to come).` : undefined}>
            <ActionForm action={forecloseLoan} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={l.id} />
              <div><label className={labelCls}>Paid on</label><input required name="on" type="date" defaultValue={today} className={inputCls} /></div>
              <div><label className={labelCls}>Receipt or reference</label><input name="ref" maxLength={100} className={inputCls} /></div>
              <div className="sm:col-span-2"><label className={labelCls}>Note</label><input name="note" maxLength={300} className={inputCls} /></div>
              <div><Submit className={btnDanger} pending="Working">Record payment and close</Submit></div>
            </ActionForm>
          </Section>
        </div>
      )}
    </div>
  );
}
