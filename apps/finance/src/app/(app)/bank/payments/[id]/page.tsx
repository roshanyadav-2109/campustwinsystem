import Link from "next/link";
import { notFound } from "next/navigation";
import { bankCtx } from "@/lib/bank/ctx";
import { STATUS } from "@/lib/bank/status";
import { loose } from "@/lib/loose";
import { amt, fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Table, td, Empty, Status, inputCls, labelCls, btnGhost, btnPrimary, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { submitBatch, syncBatch, settleBatch, cancelBatch } from "../../actions";

export const metadata = { title: "Payment batch" };
type Batch = { id: number; title: string; status: string; value_date: string; item_count: number; total: number; pay_format: string; maker_id: string; exported_at: string | null; export_count: number; note: string | null; bank_account_id: number; approval_id: number | null };
type Item = { id: number; payee_name: string; account_last4: string | null; ifsc: string | null; amount: number; narration: string | null; bank_changed_recently: boolean; bill_id: number | null; voucher_id: number | null; live: boolean };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await bankCtx("view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const l = loose(ctx.db);
  // moves "waiting" to approved / turned down once a checker has decided
  await l.rpc("pay_batch_sync", { p_batch: Number(id) });
  const [{ data: b }, { data: items }] = await Promise.all([
    l.from("pay_batch").select("*").eq("id", Number(id)).eq("org_id", ctx.org.id).maybeSingle(),
    l.from("pay_item").select("id, payee_name, account_last4, ifsc, amount, narration, bank_changed_recently, bill_id, voucher_id, live").eq("batch_id", Number(id)).order("id"),
  ]);
  if (!b) notFound();
  const batch = b as Batch, its = (items ?? []) as Item[];
  const { data: check } = ["draft", "submitted", "approved", "exported"].includes(batch.status) ? await l.rpc("pay_batch_check", { p_batch: batch.id }) : { data: null };
  const issues = (check?.issues ?? []) as { item: number; name: string; reason: string }[];
  const warns = (check?.warnings ?? []) as string[];
  const mine = batch.maker_id === ctx.userId;
  const st = STATUS[batch.status] ?? [batch.status, "off"];
  const issueOf = new Map(issues.map((i) => [i.item, i.reason]));
  return (
    <div>
      <PageHeader title={batch.title} sub={`${batch.item_count} payments, ${amt(batch.total)}, to be paid on ${fmtDate(batch.value_date)}, ${batch.pay_format.toUpperCase()} layout`}>
        <Status tone={st[1]}>{st[0]}</Status>
      </PageHeader>
      {batch.note && <p className="mb-3 text-[13.5px] text-cx-text-2">{batch.note}</p>}
      {issues.length > 0 && (
        <p role="alert" className="mb-3 rounded-md border border-cx-line bg-cx-raised px-4 py-3 text-[13.5px] text-cx-bad">{issues.length} payment(s) fail the bank checks and must be fixed before this can go for approval. See the list below.</p>
      )}
      {warns.map((w) => <p key={w} className="mb-2 text-[13px] text-cx-warn">{w}</p>)}
      <Section flush>
        {its.length ? (
          <Table head={[{ label: "Payee" }, { label: "Account" }, { label: "IFSC" }, { label: "For" }, { label: "Amount", right: true }, { label: "" }]}>
            {its.map((i) => (
              <tr key={i.id}>
                <td className={td}>{i.payee_name}{i.bank_changed_recently && <span className="block text-[12px] text-cx-warn">Bank details changed in the last 14 days</span>}{issueOf.get(i.id) && <span className="block text-[12px] text-cx-bad">{issueOf.get(i.id)}</span>}</td>
                <td className={td}>{i.account_last4 ? `XXXX${i.account_last4}` : "none"}</td><td className={td}>{i.ifsc}</td>
                <td className={td}>{i.bill_id ? <Link href={`/v/${i.bill_id}`} className={linkCls}>{i.narration}</Link> : i.narration}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(i.amount)}</td>
                <td className={`${td} text-right`}>{i.voucher_id ? <Link href={`/v/${i.voucher_id}`} className={linkCls}>Payment</Link> : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No payments.</Empty>}
      </Section>

      <div className="mt-4 flex flex-wrap items-start gap-3">
        {batch.status === "draft" && ctx.manage && (
          <ActionForm action={submitBatch}><input type="hidden" name="id" value={batch.id} /><Submit className={btnPrimary} pending="Sending">Send for approval</Submit></ActionForm>
        )}
        {batch.status === "submitted" && (
          <p className="max-w-xl text-[13.5px] text-cx-text-2">
            {mine ? "You prepared this batch, so a different person with the approver role must approve it" : "Waiting for a checker"} under <Link href="/approvals" className={linkCls}>Approvals</Link>. Nobody can approve their own batch.
            <ActionForm action={syncBatch} className="mt-2"><input type="hidden" name="id" value={batch.id} /><Submit className={btnGhost}>Check again</Submit></ActionForm>
          </p>
        )}
        {["approved", "exported"].includes(batch.status) && ctx.manage && issues.length === 0 && (
          <div>
            <a href={`/api/bank/payment-file/${batch.id}`} className={btnPrimary}>Download the bank file</a>
            <p className="mt-2 max-w-xl text-[12.5px] text-cx-muted">Upload it in your bank&apos;s bulk payment screen. These layouts follow what banks document for corporate customers but are not bank-approved: check one small batch with your bank first. Each download is logged{batch.export_count ? ` (downloaded ${batch.export_count} time${batch.export_count > 1 ? "s" : ""})` : ""}.</p>
          </div>
        )}
        {batch.status === "exported" && ctx.manage && (
          <ActionForm action={settleBatch} className="grid gap-2 rounded-md border border-cx-line p-3">
            <p className="max-w-md text-[13px] text-cx-text-2">After the bank has accepted the file, record the payments in the books (one payment voucher per payee, matched to its bill).</p>
            <div><label className={labelCls} htmlFor="s-d">Paid on</label><input id="s-d" name="date" type="date" max={todayIST()} defaultValue={batch.value_date <= todayIST() ? batch.value_date : todayIST()} className={inputCls} /></div>
            <input type="hidden" name="id" value={batch.id} />
            <div><Submit className={btnPrimary} pending="Recording">Record the payments</Submit></div>
          </ActionForm>
        )}
        {ctx.manage && !["settled", "cancelled", "rejected"].includes(batch.status) && (
          <ActionForm action={cancelBatch} className="flex items-center gap-2"><input type="hidden" name="id" value={batch.id} />
            <input name="reason" placeholder="Reason" aria-label="Reason" className={`${inputCls} w-48`} /><Submit className={btnDanger}>Cancel batch</Submit></ActionForm>
        )}
      </div>
    </div>
  );
}
