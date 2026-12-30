import { Who } from "@/components/who";
import Link from "next/link";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { amt } from "@/lib/format";
import { ORDER_STATUS, PROVIDER_LABEL } from "@/lib/gateways";
import { PageHeader, Section, Table, td, tdHide, Empty, Status, inputCls, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { resolveOrder, retryOrder } from "../online-actions";

export const metadata = { title: "Online payments" };

type Order = { id: number; public_id: string; kind: string; created_at: string; amount: number; status: string; mode: string; provider: string;
  failure_reason: string | null; refund_due: number; refunded_amount: number; received_amount: number | null; method: string | null;
  payer_id: number | null; payer_name: string | null; applicant_name: string | null; receipt_id: number | null; applicant_receipt_id: number | null;
  payer: { name: string; admission_no: string } | null; receipt: { number: string } | null };
const TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { created: "off", pending: "warn", paid: "ok", failed: "off", expired: "off", review: "bad" };
const when = (s: string) => new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// 0864 (G9): what families paid online in CampusTwin, and the payments that need the office (a second payment for the same bill, less
// money than the bill, a refund at the gateway, a receipt that could not be made, a bank that never confirmed).
export default async function OnlinePayments() {
  const ctx = await feeCtx("all");
  const l = loose(ctx.db);
  const sel = "id, public_id, kind, created_at, amount, status, mode, provider, failure_reason, refund_due, refunded_amount, received_amount, method, payer_id, payer_name, applicant_name, receipt_id, applicant_receipt_id, "
    + "payer:payer!fee_pay_order_org_id_payer_id_fkey(name, admission_no), receipt:fee_receipt!fee_pay_order_org_id_receipt_id_fkey(number)";
  const [att, all] = await Promise.all([
    l.from("fee_pay_order").select(sel).eq("org_id", ctx.org.id).or("status.eq.review,refund_due.gt.0").order("created_at").limit(300),
    l.from("fee_pay_order").select(sel).eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(100),
  ]);
  const attention = (att.data ?? []) as Order[], orders = (all.data ?? []) as Order[];
  const canAct = ctx.caps.setup && !ctx.readOnly;
  const who = (o: Order) => o.kind === "application"
    ? <Who name={o.applicant_name ?? o.payer_name ?? "Applicant"} small="Application fee" />
    : <Who id={o.payer_id} name={o.payer?.name ?? o.payer_name ?? "Payer"} href={`/fees/payers/${o.payer_id}`} />;
  const receiptOf = (o: Order) => o.receipt_id
    ? <Link href={`/print/receipt/${o.receipt_id}`} className={`${linkCls} whitespace-nowrap`}>{o.receipt?.number}</Link>
    : o.applicant_receipt_id ? <span className="whitespace-nowrap">{o.public_id.toUpperCase()}</span> : null;
  return (
    <div>
      <PageHeader title="Online payments" sub="Families pay in CampusTwin into your merchant account.">
        {ctx.caps.setup && <Link href="/fees/gateways" className={btnGhost}>Online payment companies</Link>}
      </PageHeader>

      {attention.length > 0 && (
        <div className="mb-4">
          <Section title="Needs checking" flush>
            <Table head={[{ label: "Paid by" }, { label: "Admission no", hide: true }, { label: "Amount", right: true }, { label: "What happened" }, { label: "" }]}>
              {attention.map((o) => (
                <tr key={o.id}>
                  <td className={td}>{who(o)}<span className="block text-[12px] text-cx-faint">{when(o.created_at)}</span></td><td className={tdHide}>{o.payer?.admission_no}</td>
                  <td className={`${td} text-right tabular-nums`}>{amt(o.amount)}{Number(o.refund_due) > 0 && <span className="block text-[12px] text-cx-bad">refund due {amt(o.refund_due)}</span>}</td>
                  <td className={td}>{o.failure_reason ?? "Check this payment"}</td>
                  <td className={`${td} text-right`}>
                    {canAct && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {(o.failure_reason ?? "").startsWith("Paid, but the receipt could not be made") && !o.receipt_id && !o.applicant_receipt_id && (
                          <ActionForm action={retryOrder}><input type="hidden" name="id" value={o.id} /><Submit className={btnPrimary} pending="Making">Make the receipt</Submit></ActionForm>
                        )}
                        <details><summary className={`${btnGhost} cursor-pointer`}>Resolve</summary>
                          <ActionForm action={resolveOrder} className="mt-2 flex gap-2"><input type="hidden" name="id" value={o.id} />
                            <input name="note" placeholder="What was done" className={`${inputCls} w-56`} required /><Submit className={btnGhost} pending="Saving">Save</Submit></ActionForm>
                        </details>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      )}

      <Section title="Latest payments" flush>
        {orders.length ? (
          <Table head={[{ label: "When" }, { label: "Paid by" }, { label: "Admission no", hide: true }, { label: "Amount", right: true }, { label: "Status" }, { label: "Receipt" }, { label: "Online payment" }]}>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className={`${td} whitespace-nowrap`}>{when(o.created_at)}</td>
                <td className={td}>{who(o)}</td><td className={tdHide}>{o.payer?.admission_no}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(o.amount)}{Number(o.refunded_amount) > 0 && <span className="block text-[12px] text-cx-muted">refunded {amt(o.refunded_amount)}</span>}</td>
                <td className={td}><Status tone={TONE[o.status] ?? "off"}>{ORDER_STATUS[o.status] ?? o.status}</Status></td>
                <td className={td}>{receiptOf(o)}</td>
                <td className={td}>{PROVIDER_LABEL[o.provider] ?? o.provider}{o.mode === "test" ? " (test)" : ""}{o.method ? <span className="block text-[12px] text-cx-faint">{o.method}</span> : null}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No one has paid online yet.</Empty>}
      </Section>
    </div>
  );
}
