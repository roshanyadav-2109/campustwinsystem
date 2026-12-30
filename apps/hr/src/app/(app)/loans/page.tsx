import { Who } from "@/components/who";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { inr, monthLabel } from "@/lib/payroll";
import { LOAN_STATUS } from "@/lib/flow";
import { PageHeader, Section, Empty, Status, Table, td, tdHide, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { requestLoan } from "./actions";

export const metadata = { title: "Loans and advance pay" };
export const dynamic = "force-dynamic";

type Row = { id: number; employee?: string; code?: string; kind: string; principal: number; tenure: number; emi: number | null; status: string; annual_rate: number; start_month: string | null; outstanding: number };
const tone = (s: string): "ok" | "warn" | "bad" | "off" => (s === "active" ? "ok" : s === "requested" ? "warn" : s === "rejected" ? "bad" : "off");

function LoanTable({ rows, who }: { rows: Row[]; who: boolean }) {
  return (
    <Table head={[...(who ? [{ label: "Person" }, { label: "ID no.", hide: true }] : []), { label: "Loan" }, { label: "Amount", right: true }, { label: "Monthly cut", right: true }, { label: "Still to pay", right: true }, { label: "Status" }]}>
      {rows.map((l) => (
        <tr key={l.id}>
          {who && <><td className={td}><Who id={l.code} name={l.employee ?? "Staff member"} /></td><td className={tdHide}>{l.code}</td></>}
          <td className={td}><Link href={`/loans/${l.id}`} className={linkCls}>{l.kind === "advance" ? "Salary advance" : "Loan"} #{l.id}</Link>
            <p className="text-[12px] text-cx-faint">{l.tenure} instalments{l.kind === "loan" ? ` at ${l.annual_rate}%` : ""}{l.start_month ? ` from ${monthLabel(l.start_month)}` : ""}</p></td>
          <td className={`${td} text-right tabular-nums`}>{inr(l.principal)}</td>
          <td className={`${td} text-right tabular-nums`}>{l.emi ? inr(l.emi) : ""}</td>
          <td className={`${td} text-right tabular-nums`}>{l.status === "active" || l.status === "closed" ? inr(l.outstanding) : ""}</td>
          <td className={td}><Status tone={tone(l.status)}>{LOAN_STATUS[l.status] ?? l.status}</Status></td>
        </tr>
      ))}
    </Table>
  );
}

export default async function Loans({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const payroll = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head");
  if (!ctx.employeeId && !ctx.canSeePay) redirect("/home");
  const [mine, all, people] = await Promise.all([
    ctx.employeeId ? db.rpc("loans_list", { p_org: ctx.org.id, p_scope: "mine" }) : Promise.resolve({ data: [] }),
    ctx.canSeePay ? db.rpc("loans_list", { p_org: ctx.org.id, p_scope: "all" }) : Promise.resolve({ data: [] }),
    payroll ? db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500) : Promise.resolve({ data: [] }),
  ]);
  const waiting = ((all.data ?? []) as Row[]).filter((l) => l.status === "requested");
  const rest = ((all.data ?? []) as Row[]).filter((l) => l.status !== "requested");

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title="Loans and advance pay" />
      {ctx.canSeePay && waiting.length > 0 && <Section title="Waiting for approval" flush><LoanTable rows={waiting} who /></Section>}
      {ctx.canSeePay && <Section title="All loans" flush>{rest.length ? <LoanTable rows={rest} who /> : <Empty>No loans yet.</Empty>}</Section>}
      {ctx.employeeId && <Section title="My loans" flush>{(mine.data ?? []).length ? <LoanTable rows={(mine.data ?? []) as Row[]} who={false} /> : <Empty>You have no loans or advances.</Empty>}</Section>}
      <Section title="Ask for a loan or advance" desc="Payroll decides the interest and instalments.">
        <ActionForm action={requestLoan} className="grid gap-3 sm:grid-cols-4" reset>
          {payroll && (
            <div className="sm:col-span-4"><label className={labelCls}>For</label>
              <select name="employee" defaultValue={sp.e ?? ""} className={inputCls}>
                <option value="">Myself</option>
                {((people.data ?? []) as { id: number; full_name: string; code: string }[]).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}
              </select></div>
          )}
          <div><label className={labelCls}>Kind</label><select required name="kind" className={inputCls}><option value="advance">Salary advance</option><option value="loan">Loan</option></select></div>
          <div><label className={labelCls}>Amount (whole rupees)</label><input required name="principal" inputMode="numeric" className={inputCls} /></div>
          <div><label className={labelCls}>Instalments (months)</label><input required name="tenure" inputMode="numeric" className={inputCls} /></div>
          <div><label className={labelCls}>Reason</label><input name="reason" maxLength={300} className={inputCls} /></div>
          <div className="sm:col-span-4"><Submit className={btnPrimary} pending="Sending">Send request</Submit></div>
        </ActionForm>
      </Section>
    </div>
  );
}
