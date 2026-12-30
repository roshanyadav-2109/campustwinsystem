import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt, fmtDate } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Empty, linkCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { postRun } from "../actions";

export const metadata = { title: "Charge fees" };

export default async function Demands({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const { db, org } = await feeCtx("setup");
  const sp = await searchParams;
  const l = loose(db);
  const batchId = /^\d+$/.test(sp.batch ?? "") ? Number(sp.batch) : null;
  const { data: runs } = await l.from("fee_batch").select("id, kind, label, run_on, payers, total, created_at").eq("org_id", org.id).order("id", { ascending: false }).limit(50);
  let waiting = 0;
  if (batchId) {
    const { count } = await l.from("fee_demand").select("id", { count: "exact", head: true }).eq("batch_id", batchId).is("voucher_id", null).gt("net", 0);
    waiting = count ?? 0;
  }
  let sample: { id: number; label: string; gross: number; concession: number; net: number; due_date: string; payer: { id: number; name: string; admission_no: string } }[] = [];
  if (batchId) {
    const { data } = await l.from("fee_demand").select("id, label, gross, concession, net, due_date, payer:payer!fee_demand_org_id_payer_id_fkey(id, name, admission_no)").eq("batch_id", batchId).order("id").limit(100);
    sample = data ?? [];
  }
  return (
    <div>
      <PageHeader title="Charge fees" sub="Every billing and fine run, newest first. Bill fees from a fee structure; charge fines from Discounts, fines and receipts." />
      <Section flush>
        {(runs ?? []).length ? (
          <Table head={[{ label: "Run" }, { label: "Kind" }, { label: "Date" }, { label: "Students", right: true }, { label: "Amount", right: true }]}>
            {(runs as { id: number; kind: string; label: string; run_on: string; payers: number; total: number }[]).map((r) => (
              <tr key={r.id}><td className={td}><Link href={`/fees/demands?batch=${r.id}`} className={linkCls}>{r.label}</Link></td><td className={td}>{r.kind === "demand" ? "Fee bills" : r.kind === "fine" ? "Fines" : "Charge"}</td>
                <td className={td}>{fmtDate(r.run_on)}</td><td className={`${td} text-right tabular-nums`}>{r.payers}</td><td className={`${td} text-right tabular-nums`}>{amt(r.total)}</td></tr>
            ))}
          </Table>
        ) : <Empty>Nothing has been billed yet. Open a fee structure to bill fees.</Empty>}
      </Section>
      {batchId && (
        <div className="mt-4">
          {waiting > 0 && (
            <div className="mb-3 flex items-center gap-3 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13.5px]">
              <span>{waiting} bills in this run are not in the books yet.</span>
              <ActionForm action={postRun}><input type="hidden" name="batch" value={batchId} /><Submit className={btnPrimary} pending="Posting">Record in the books</Submit></ActionForm>
            </div>
          )}
          <Section title={`Run ${batchId}`} flush>
            {sample.length ? (
              <Table head={[{ label: "Student" }, { label: "Admission no", hide: true }, { label: "Bill" }, { label: "Due" }, { label: "Gross", right: true }, { label: "Discount", right: true }, { label: "To pay", right: true }]}>
                {sample.map((d) => <tr key={d.id}><td className={td}><Who id={d.payer.id} name={d.payer.name} /></td><td className={tdHide}>{d.payer.admission_no}</td><td className={td}>{d.label}</td><td className={td}>{fmtDate(d.due_date)}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(d.gross)}</td><td className={`${td} text-right tabular-nums`}>{amt(d.concession, true)}</td><td className={`${td} text-right tabular-nums`}>{amt(d.net)}</td></tr>)}
              </Table>
            ) : <Empty>Nobody was billed in this run (everyone already had it).</Empty>}
          </Section>
        </div>
      )}
    </div>
  );
}
