import { Who } from "@/components/who";
import Link from "next/link";
import { redirect } from "next/navigation";
import { feeCtx } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { fmtDate, amt } from "@/lib/format";
import { PROVIDER_LABEL } from "@/lib/gateways";
import { PageHeader, Section, Empty, Table, td, inputBase, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { GatewayDetailButton, type GwPayment } from "@/components/gateway-payment";
import { reviewPayment, refundNoted } from "../instant-actions";

export const metadata = { title: "Payments to check" };

// 1077: payments a gateway reported (by notice or sync) that could not be recorded on their own, and refunds to record in Fees.
type Row = GwPayment & { id: number; batch_id: number; match: string | null; match_note: string | null; match_payer_id: number | null; error: string | null };
type Refund = { id: number; provider: string; payment_id: string; amount: number; refunded: number; refund_at: string; payer_name: string | null; receipt_id: number | null };

const when = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");

export default async function Review() {
  const ctx = await feeCtx("setup");
  if (!ctx.hasAny(["owner", "finance_head"])) redirect("/fees");
  const l = loose(ctx.db);
  const [{ data: boxes }, { data: refunds }] = await Promise.all([
    l.from("gateway_import").select("id, provider, mode").eq("org_id", ctx.org.id).eq("source", "notice"),
    l.from("gateway_payment").select("id, provider, payment_id, amount, refunded, refund_at, payer_name, receipt_id").eq("org_id", ctx.org.id).gt("refunded", 0).is("refund_noted_at", null).order("refund_at", { ascending: false }).limit(100),
  ]);
  const inbox = new Map(((boxes ?? []) as { id: number; provider: string; mode: string }[]).map((b) => [b.id, b]));
  const { data: found } = inbox.size
    ? await l.from("gateway_import_row").select("id, batch_id, payment_id, order_id, amount, currency, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw, match, match_note, match_payer_id, error")
      .eq("org_id", ctx.org.id).in("batch_id", [...inbox.keys()]).in("outcome", ["pending", "error"]).order("paid_at", { ascending: false }).limit(100)
    : { data: [] };
  const rows = (found ?? []) as Row[];
  const ids = [...new Set(rows.map((r) => r.match_payer_id).filter(Boolean))];
  const { data: payers } = ids.length ? await l.from("payer").select("id, name, admission_no").eq("org_id", ctx.org.id).in("id", ids) : { data: [] };
  const names = new Map(((payers ?? []) as { id: number; name: string; admission_no: string }[]).map((p) => [p.id, p]));
  const back = (refunds ?? []) as Refund[];
  return (
    <div className="space-y-8">
      <PageHeader title="Payments to check" />
      <p className="text-[13.5px] text-cx-muted"><Link href="/fees/gateways" className={linkCls}>Online payment companies</Link></p>
      <Section flush title="Payments not recorded yet">
        {rows.length ? (
          <Table head={[{ label: "Paid at" }, { label: "Online payment" }, { label: "Paid by" }, { label: "Amount", right: true }, { label: "Why" }, { label: "Record" }]}>
            {rows.map((r) => {
              const b = inbox.get(r.batch_id)!, who = r.match_payer_id ? names.get(r.match_payer_id) : undefined;
              return (
                <tr key={r.id}>
                  <td className={td}>{when(r.paid_at)}</td>
                  <td className={td}>{PROVIDER_LABEL[b.provider] ?? b.provider}{b.mode === "test" ? " (test mode)" : ""}<br /><GatewayDetailButton p={r} label="Details" /></td>
                  <td className={td}><Who id={r.match_payer_id} name={r.payer_name ?? "No name"} small={[r.payer_phone, r.payer_email].filter(Boolean).join(", ")} /></td>
                  <td className={`${td} text-right tabular-nums`}>{amt(r.amount)}</td>
                  <td className={td}>{r.error ?? (who ? `${r.match_note}: ${who.name}` : "No student matches")}</td>
                  <td className={td}>
                    <div className="flex flex-wrap items-center gap-2">
                      <ActionForm action={reviewPayment} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={r.id} /><input type="hidden" name="do" value="student" />
                        <label className="text-[12.5px] text-cx-muted" htmlFor={`a-${r.id}`}>Admission number<span aria-hidden className="text-cx-bad"> *</span></label>
                        <input id={`a-${r.id}`} name="admission" required defaultValue={who?.admission_no ?? ""} className={`${inputBase} w-32`} autoComplete="off" />
                        <Submit className={btnPrimary} pending="Recording">Record</Submit>
                      </ActionForm>
                      <ActionForm action={reviewPayment}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="do" value="unmatched" /><Submit className={btnGhost} pending="Recording">Record as unmatched</Submit></ActionForm>
                      <ActionForm action={reviewPayment}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="do" value="ignore" /><Submit className={btnQuiet} pending="Setting aside">Set aside</Submit></ActionForm>
                    </div>
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty>Nothing is waiting.</Empty>}
      </Section>
      {back.length > 0 && (
        <Section flush title="Refunded at the gateway">
          <Table head={[{ label: "Reported" }, { label: "Online payment" }, { label: "Payment" }, { label: "Paid", right: true }, { label: "Refunded", right: true }, { label: "" }]}>
            {back.map((p) => (
              <tr key={p.id}>
                <td className={td}>{fmtDate(p.refund_at.slice(0, 10))}</td>
                <td className={td}>{PROVIDER_LABEL[p.provider] ?? p.provider}</td>
                <td className={td}>{p.receipt_id ? <Link href={`/print/receipt/${p.receipt_id}`} className={linkCls}>{p.payment_id}</Link> : p.payment_id}{p.payer_name ? `, ${p.payer_name}` : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(p.amount)}</td>
                <td className={`${td} text-right tabular-nums`}>{amt(p.refunded)}</td>
                <td className={td}><ActionForm action={refundNoted}><input type="hidden" name="id" value={p.id} /><Submit className={btnGhost} pending="Saving">Recorded in Fees</Submit></ActionForm></td>
              </tr>
            ))}
          </Table>
        </Section>
      )}
    </div>
  );
}
