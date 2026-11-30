import { requireBooks } from "@/lib/context";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { tyNow, tyLabel, QUARTER_LABEL } from "@/lib/tax";
import { PageHeader, Section, Table, td, Empty, Kpi, kpiStrip, inputBase, btnGhost, Status } from "@/components/ui";

export const metadata = { title: "TDS deductions" };

type Row = { id: number; party: string; pan: string | null; section_code: string; credit_date: string; amount_paid: number; rate: number; tds_amount: number; reason: string | null; challan_id: number | null; bsr_code: string | null; serial_no: string | null; deposit_date: string | null };
type Late = { id: number; party: string; deduct_date: string; tds_amount: number; due_date: string; deposit_date: string | null; months: number; interest: number; deposited: boolean };

export default async function Page({ searchParams }: { searchParams: Promise<{ ty?: string; q?: string }> }) {
  const { db, org } = await requireBooks();
  const sp = await searchParams;
  const now = tyNow();
  const ty = /^20\d\d$/.test(sp.ty ?? "") ? Number(sp.ty) : now.ty;
  const q = /^[1-4]$/.test(sp.q ?? "") ? Number(sp.q) : null;
  const l = loose(db);
  const [reg, late] = await Promise.all([
    l.rpc("tds_register", { p_org: org.id, p_ty: ty, p_quarter: q }),
    l.rpc("tds_interest_report", { p_org: org.id, p_ty: ty }),
  ]);
  const rows = (reg.data ?? []) as Row[];
  const lates = ((late.data ?? []) as Late[]).filter((x) => x.months > 0);
  const tax = rows.reduce((s, r) => s + Number(r.tds_amount), 0);
  const deposited = rows.filter((r) => r.challan_id).reduce((s, r) => s + Number(r.tds_amount), 0);
  return (
    <div>
      <PageHeader title="TDS deductions" sub="Tax deducted from payments to vendors, faculty and contractors">
        <form className="flex items-center gap-2">
          <label htmlFor="ty" className="sr-only">Year</label>
          <select id="ty" name="ty" defaultValue={String(ty)} className={`${inputBase} w-auto`}>{[now.ty, now.ty - 1, now.ty - 2].map((y) => <option key={y} value={y}>{tyLabel(y)}</option>)}</select>
          <label htmlFor="q" className="sr-only">Quarter</label>
          <select id="q" name="q" defaultValue={q ? String(q) : ""} className={`${inputBase} w-auto`}><option value="">Whole year</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{QUARTER_LABEL[n]}</option>)}</select>
          <button className={btnGhost}>Show</button>
        </form>
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Tax deducted" value={`₹${amt(tax)}`} /><Kpi label="Deposited" value={`₹${amt(deposited)}`} /><Kpi label="Still to deposit" value={`₹${amt(tax - deposited)}`} sub="due by the 7th of next month" />
      </div>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Paid to" }, { label: "PAN" }, { label: "Code" }, { label: "Date" }, { label: "Amount paid", right: true }, { label: "Rate", right: true }, { label: "Tax", right: true }, { label: "Challan" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{r.party}{r.reason === "C" && <div><Status tone="warn">No PAN: higher rate</Status></div>}{r.reason === "Y" && <div className="text-[12px] text-cx-muted">below threshold</div>}{r.reason === "A" && <div className="text-[12px] text-cx-muted">lower deduction certificate</div>}</td>
                <td className={td}>{r.pan ?? ""}</td><td className={td}>{r.section_code}</td><td className={td}>{fmtDate(r.credit_date)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(r.amount_paid)}</td><td className={`${td} text-right tabular-nums`}>{Number(r.rate)}%</td><td className={`${td} text-right tabular-nums`}>{amt(r.tds_amount)}</td>
                <td className={td}>{r.challan_id ? `${r.bsr_code} / ${r.serial_no}, ${fmtDate(r.deposit_date)}` : r.tds_amount > 0 ? <Status tone="warn">Not deposited</Status> : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No deductions in this period. Tick &quot;Deduct tax at source&quot; on a bill, or use &quot;Deduct on a payment&quot;.</Empty>}
      </Section>
      {lates.length > 0 && (
        <div className="mt-6">
          <Section title="Late deposit" desc="Estimated interest for your CA to check (1.5% a month or part from the date of deduction). Not a tax computation." flush>
            <Table head={[{ label: "Paid to" }, { label: "Deducted" }, { label: "Due by" }, { label: "Deposited" }, { label: "Tax", right: true }, { label: "Months", right: true }, { label: "Interest", right: true }]}>
              {lates.map((r) => (
                <tr key={r.id}><td className={td}>{r.party}</td><td className={td}>{fmtDate(r.deduct_date)}</td><td className={td}>{fmtDate(r.due_date)}</td><td className={td}>{r.deposited ? fmtDate(r.deposit_date) : "Not yet"}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.tds_amount)}</td><td className={`${td} text-right tabular-nums`}>{r.months}</td><td className={`${td} text-right tabular-nums`}>{amt(r.interest)}</td></tr>
              ))}
            </Table>
          </Section>
        </div>
      )}
    </div>
  );
}
