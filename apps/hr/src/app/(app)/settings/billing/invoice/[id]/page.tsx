import { notFound } from "next/navigation";
import { requireOwnerOrHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { rupees } from "@/lib/states";
import { fmtDate } from "@/lib/format";
import { PrintButton } from "./print-button";

export const metadata = { title: "Invoice" };

// A plain invoice the browser prints or saves as PDF (no PDF library on the Worker).
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOwnerOrHead();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const { data: i } = await loose(ctx.db).from("invoice").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!i) notFound();
  const paid = i.status === "paid";
  return (
    <div className="mx-auto max-w-[720px]">
      <div className="mb-3 flex justify-end print:hidden"><PrintButton /></div>
      <article className="rounded-[10px] border border-cx-line bg-cx-card p-8 print:border-0 print:p-0">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold text-cx-text">Invoice {i.number}</h1>
            <p className="mt-1 text-[13px] text-cx-muted">Issued {fmtDate(String(i.issued_at).slice(0, 10))} · Due {fmtDate(i.due_on)}</p>
          </div>
          <p className="text-right text-[13px] text-cx-text-2"><b className="block text-[15px] font-semibold text-cx-text">Eternity HR</b>Issued by Eternity</p>
        </div>
        <div className="mt-6 text-[13.5px]">
          <p className="text-[12.5px] text-cx-muted">Billed to</p>
          <p className="font-medium text-cx-text">{ctx.brand.name}</p>
        </div>
        <table className="mt-6 w-full text-[13.5px]">
          <thead><tr className="border-b border-cx-line text-left text-[12.5px] text-cx-muted"><th className="py-2 font-medium">Description</th><th className="py-2 text-right font-medium">Employees</th><th className="py-2 text-right font-medium">Rate</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            <tr className="border-b border-cx-line">
              <td className="py-3 text-cx-text">Eternity HR, {fmtDate(i.period_start)} to {fmtDate(i.period_end)}<span className="block text-[12.5px] text-cx-muted">{i.quantity} employees on the 1st, {i.free_employees} free, {Math.max(0, i.quantity - i.free_employees)} billed</span></td>
              <td className="py-3 text-right tabular-nums">{Math.max(0, i.quantity - i.free_employees)}</td>
              <td className="py-3 text-right tabular-nums">{rupees(i.unit_paise)}</td>
              <td className="py-3 text-right tabular-nums">{rupees(i.amount_paise)}</td>
            </tr>
          </tbody>
          <tfoot><tr><td colSpan={3} className="pt-3 text-right font-medium text-cx-text">Total (before tax)</td><td className="pt-3 text-right text-[16px] font-semibold tabular-nums text-cx-text">{rupees(i.amount_paise)}</td></tr></tfoot>
        </table>
        <p className="mt-6 text-[13px] text-cx-text-2">
          {paid ? <>Paid on {fmtDate(String(i.paid_at).slice(0, 10))} by {String(i.payment_method).replace("_", " ")}{i.payment_ref ? `, reference ${i.payment_ref}` : ""}. Thank you.</>
            : i.status === "void" ? "This invoice was cancelled." : <>Please pay by bank transfer or UPI and quote <b>{i.number}</b> as the reference. Payment details are available from Eternity support. Your account stays active once the payment is recorded.</>}
        </p>
      </article>
    </div>
  );
}
