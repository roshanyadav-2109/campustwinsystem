import { notFound } from "next/navigation";
import { requireOwnerOrAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { rupees } from "@/lib/billing";
import { fmtDate } from "@/lib/format";
import { InvoicePrint } from "./print-button";

export const metadata = { title: "Invoice" };
export const dynamic = "force-dynamic";

// A plain invoice the browser prints or saves as PDF (no PDF library on the Worker).
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOwnerOrAdmin();
  if (!ctx.isOwner && !ctx.isOfficeAdmin) notFound();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { data: i } = await loose(ctx.db).from("invoice").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!i) notFound();
  const paid = i.status === "paid";
  const extra = Math.max(0, Number(i.quantity) - Number(i.free_users));
  return (
    <div className="mx-auto max-w-[720px]">
      <div className="mb-3 flex justify-end print:hidden"><InvoicePrint /></div>
      <article className="rounded-[10px] border border-cx-line bg-cx-card p-8 print:border-0 print:p-0">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold text-cx-text">Invoice {i.number}</h1>
            <p className="mt-1 text-[13px] text-cx-muted">Issued {fmtDate(String(i.issued_at).slice(0, 10))} · Due {fmtDate(i.due_on)}</p>
          </div>
          <p className="text-right text-[13px] text-cx-text-2"><b className="block text-[15px] font-semibold text-cx-text">Eternity Alumni</b>Issued by Eternity</p>
        </div>
        <div className="mt-6 text-[13.5px]">
          <p className="text-[12.5px] text-cx-muted">Billed to</p>
          <p className="font-medium text-cx-text">{ctx.org.name}</p>
        </div>
        <table className="mt-6 w-full text-[13.5px]">
          <thead><tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted"><th className="py-2 font-medium">Description</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            <tr className="border-b border-cx-line"><td className="py-3 text-cx-text">Eternity Alumni, {fmtDate(i.period_start)} to {fmtDate(i.period_end)}<span className="block text-[12.5px] text-cx-muted">{i.free_users} verified alumni included ({i.quantity} counted)</span></td><td className="py-3 text-right tabular-nums">{rupees(Number(i.unit_paise))}</td></tr>
            {extra > 0 && <tr className="border-b border-cx-line"><td className="py-3 text-cx-text">Alumni above the plan<span className="block text-[12.5px] text-cx-muted">{Math.ceil(extra / 1000)} × 1,000 × {rupees(Number(i.extra_user_paise))}</span></td><td className="py-3 text-right tabular-nums">{rupees(Math.ceil(extra / 1000) * Number(i.extra_user_paise))}</td></tr>}
          </tbody>
          <tfoot><tr><td className="pt-3 text-right font-medium text-cx-text">Total (before tax)</td><td className="pt-3 text-right text-[16px] font-semibold tabular-nums text-cx-text">{rupees(Number(i.amount_paise))}</td></tr></tfoot>
        </table>
        <p className="mt-6 text-[13px] text-cx-text-2">
          {paid ? <>Paid on {fmtDate(String(i.paid_at).slice(0, 10))} by {String(i.payment_method).replace("_", " ")}{i.payment_ref ? `, reference ${i.payment_ref}` : ""}. Thank you.</>
            : i.status === "void" ? "This invoice was cancelled." : <>Please pay by bank transfer or UPI and quote <b>{i.number}</b> as the reference. Payment details are available from Eternity support. Your account stays active once the payment is recorded.</>}
        </p>
      </article>
    </div>
  );
}
