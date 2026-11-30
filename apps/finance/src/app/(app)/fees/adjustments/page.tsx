import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, linkCls } from "@/components/ui";

export const metadata = { title: "Refunds and waivers" };
const KIND: Record<string, string> = { waiver: "Waiver", refund: "Refund of advance", deposit_refund: "Deposit returned", receipt_cancel: "Receipt cancelled" };

export default async function Adjustments() {
  const { db, org, caps } = await feeCtx("read");
  const l = loose(db);
  const [done, waiting] = await Promise.all([
    l.from("fee_adjustment").select("id, kind, amount, reason, created_at, payer:payer!fee_adjustment_org_id_payer_id_fkey(id, name, admission_no)").eq("org_id", org.id).order("id", { ascending: false }).limit(100),
    l.from("approval").select("id, kind, summary, amount, status, created_at").eq("org_id", org.id).in("kind", ["refund", "fine_waiver", "receipt_cancel", "concession"]).in("status", ["pending", "approved"]).order("id", { ascending: false }).limit(50),
  ]);
  return (
    <div>
      <PageHeader title="Refunds and waivers" sub="Waivers, refunds, cancelled receipts and concessions need a second person" />
      <Section title="Waiting" desc={caps.approve ? "Open Approvals to decide. Once approved, the person who asked repeats the action from the payer page." : "Approved requests are completed by the person who asked, from the payer page."} flush>
        {(waiting.data ?? []).length ? (
          <Table head={[{ label: "Request" }, { label: "Amount", right: true }, { label: "Status" }]}>
            {(waiting.data as { id: number; kind: string; summary: string | null; amount: number | null; status: string }[]).map((a) => (
              <tr key={a.id}><td className={td}>{a.summary ?? a.kind}</td><td className={`${td} text-right tabular-nums`}>{a.amount != null ? amt(a.amount) : ""}</td><td className={td}>{a.status === "pending" ? "Waiting for approval" : "Approved, ready to complete"}</td></tr>
            ))}
          </Table>
        ) : <Empty>Nothing is waiting.</Empty>}
        {caps.approve && <p className="border-t border-cx-line px-5 py-3 text-[13px]"><Link href="/approvals" className={linkCls}>Open approvals</Link></p>}
      </Section>
      <div className="mt-4">
        <Section title="Done" flush>
          {(done.data ?? []).length ? (
            <Table head={[{ label: "Date" }, { label: "What" }, { label: "Payer" }, { label: "Reason" }, { label: "Amount", right: true }]}>
              {(done.data as { id: number; kind: string; amount: number; reason: string; created_at: string; payer: { id: number; name: string; admission_no: string } }[]).map((a) => (
                <tr key={a.id}><td className={td}>{fmtDate(a.created_at.slice(0, 10))}</td><td className={td}>{KIND[a.kind]}</td>
                  <td className={td}><Link href={`/fees/payers/${a.payer.id}`} className={linkCls}>{a.payer.name}</Link> <span className="text-cx-faint">{a.payer.admission_no}</span></td><td className={td}>{a.reason}</td><td className={`${td} text-right tabular-nums`}>{amt(a.amount, true)}</td></tr>
              ))}
            </Table>
          ) : <Empty>Nothing yet.</Empty>}
        </Section>
      </div>
    </div>
  );
}
