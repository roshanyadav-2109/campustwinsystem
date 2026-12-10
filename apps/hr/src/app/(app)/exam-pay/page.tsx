import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { inr, monthLabel } from "@/lib/payroll";
import { fmtDate } from "@/lib/format";
import { STATE } from "@/lib/exam-pay";
import { PageHeader, Section, Table, td, Empty, Status } from "@/components/ui";

export const metadata = { title: "Exam duties and pay" };
export const dynamic = "force-dynamic";

type Row = { id: number; campus_name: string; session_name: string; last_paper: string | null; duty_type: string; duty_label: string; qty: number;
  rate: number | null; amount: number | null; state: string; pay_month: string | null; paid_on: string | null };

// A teacher's own exam duties (sent by the exam cell in CampusTwin) and the pay HR approved for them (0934).
export default async function MyExamPay() {
  const ctx = await getCtx();
  if (!ctx.employeeId) redirect("/home");
  const { data } = await loose(ctx.db).rpc("my_exam_pay", { p_org: ctx.org.id });
  const rows = (data ?? []) as Row[];
  const paid = rows.filter((r) => r.state === "paid").reduce((a, r) => a + Number(r.amount ?? 0), 0);
  const due = rows.filter((r) => r.state === "approved" || r.state === "in_payroll").reduce((a, r) => a + Number(r.amount ?? 0), 0);
  return (
    <div className="max-w-[1000px] space-y-4">
      <PageHeader title="Exam duties and pay" sub={rows.length ? `Paid Rs ${inr(paid)}${due ? `, approved and still to come Rs ${inr(due)}` : ""}.` : undefined} />
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Exam" }, { label: "Duty" }, { label: "Count", right: true }, { label: "Rate", right: true }, { label: "Amount (Rs)", right: true }, { label: "Status" }]}>
            {rows.map((r) => {
              const tone = STATE[r.state] ?? { label: r.state, tone: "off" as const };
              return (
                <tr key={r.id}>
                  <td className={td}>{r.session_name}<p className="text-[12px] text-cx-faint">{r.campus_name}{r.last_paper ? `, ${fmtDate(r.last_paper)}` : ""}</p></td>
                  <td className={td}>{r.duty_label}</td>
                  <td className={`${td} text-right tabular-nums`}>{Number(r.qty)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.rate != null ? inr(r.rate) : ""}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.amount != null ? inr(r.amount) : ""}</td>
                  <td className={td}><Status tone={tone.tone}>{r.state === "unmatched" ? "Waiting for approval" : tone.label}</Status>
                    {r.pay_month && r.state !== "paid" && <p className="text-[12px] text-cx-faint">With pay for {monthLabel(r.pay_month)}</p>}
                    {r.paid_on && <p className="text-[12px] text-cx-faint">{fmtDate(r.paid_on)}</p>}</td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No exam duties yet. The exam cell sends them once an exam is over.</Empty>}
      </Section>
    </div>
  );
}
