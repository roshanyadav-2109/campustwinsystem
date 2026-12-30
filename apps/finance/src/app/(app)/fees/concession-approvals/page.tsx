import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, inputBase, btnGhost, linkCls } from "@/components/ui";
import { isoFromNow } from "@/lib/clock";

export const metadata = { title: "Approve discounts" };
type Row = { asked_on: string; payer_id: number; admission_no: string; payer: string; class_key: string | null; rule: string; rule_kind: string; pct: number | null; flat: number | null;
  state: string; approval_status: string; asked_by: string | null; decided_by: string | null; decided_on: string | null; reason: string | null };
const STATUS: Record<string, string> = { pending: "Waiting for approval", approved: "Approved", used: "Approved and given", rejected: "Turned down", cancelled: "Cancelled" };

// Every concession given or asked for in a period: who asked, who approved and when. A concession needs a second person unless its rule says otherwise.
export default async function ConcessionApprovals({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const { db, org } = await feeCtx("all");
  const sp = await searchParams;
  const today = todayIST();
  const day = (s: string | undefined, d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? "") ? s! : d);
  const back = isoFromNow(-90 * 86400000).slice(0, 10);
  const from = day(sp.from, back), to = day(sp.to, today);
  const { data } = await loose(db).rpc("fee_concession_approvals", { p_org: org.id, p_from: from, p_to: to });
  const rows = (data ?? []) as Row[];
  return (
    <div>
      <PageHeader title="Approve discounts" sub={`${fmtDate(from)} to ${fmtDate(to)}`}>
        <Link href="/fees/rules" className={btnGhost}>Discount rules</Link>
      </PageHeader>
      <form className="mb-3 flex flex-wrap items-center gap-2">
        <input type="date" name="from" defaultValue={from} aria-label="From" className={`${inputBase} w-auto`} />
        <input type="date" name="to" defaultValue={to} aria-label="To" className={`${inputBase} w-auto`} />
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "Asked" }, { label: "Student" }, { label: "Admission no", hide: true }, { label: "Discount" }, { label: "State" }, { label: "Approval" }, { label: "Asked by" }, { label: "Decided by" }, { label: "Note" }]}>
            {rows.map((r, i) => (
              <tr key={i}><td className={td}>{fmtDate(r.asked_on)}</td>
                <td className={td}><Who id={r.payer_id} name={r.payer} small={r.class_key} href={`/fees/payers/${r.payer_id}`} /></td><td className={tdHide}>{r.admission_no}</td>
                <td className={td}>{r.rule} {r.pct != null ? `(${Number(r.pct)}%)` : r.flat != null ? `(${Number(r.flat)} per instalment)` : ""}</td>
                <td className={td}>{r.state}</td><td className={td}>{STATUS[r.approval_status] ?? r.approval_status}</td>
                <td className={td}>{r.asked_by}</td><td className={td}>{r.decided_by ? `${r.decided_by}${r.decided_on ? `, ${fmtDate(r.decided_on)}` : ""}` : ""}</td><td className={td}>{r.reason}</td></tr>
            ))}
          </Table>
        ) : <Empty>No discounts in this period.</Empty>}
      </Section>
    </div>
  );
}
