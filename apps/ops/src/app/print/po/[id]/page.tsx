/* eslint-disable @typescript-eslint/no-explicit-any */
import { notFound } from "next/navigation";
import { purCtx, num } from "@/lib/purchase/data";
import { money, qty } from "@/lib/library/ui";
import { fmtDate } from "@/lib/format";
import { PrintButton } from "@/lib/purchase/print-button";

export const metadata = { title: "Purchase order" };

// The printable purchase order. It lives outside the app frame so the printout is only the order.
export default async function PrintPo({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const { ctx, ldb, access } = await purCtx();
  if (!access.reader) notFound();
  const o = ldb.schema("ops");
  const { data: p } = await o.from("pur_po").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [ln, vn, rq] = await Promise.all([
    o.from("pur_po_line").select("*").eq("po_id", id).order("line_no"),
    o.from("pur_vendor").select("name, gstin, pan, address, phone, email").eq("id", p.vendor_id).maybeSingle(),
    o.from("pur_request").select("req_no, dept_name").eq("id", p.request_id).maybeSingle(),
  ]);
  const lines = (ln.data ?? []) as any[];
  const v = vn.data as any;
  return (
    <main className="mx-auto max-w-[860px] bg-white p-8 text-[13.5px] text-black print:p-0">
      <div className="mb-4 flex items-start justify-between print:hidden"><p className="text-[13px] text-neutral-500">Print this page or save it as a PDF.</p><PrintButton /></div>
      <header className="flex items-start justify-between border-b border-black pb-3">
        <div><h1 className="text-[20px] font-semibold">{ctx.school.name}</h1><p>Purchase order</p></div>
        <div className="text-right"><p className="text-[18px] font-semibold">{p.po_no}</p><p>Date {fmtDate(p.po_date)}</p>{rq.data?.req_no ? <p>Request {rq.data.req_no}</p> : null}</div>
      </header>
      <section className="my-4 grid grid-cols-2 gap-6">
        <div><p className="text-[12px] uppercase text-neutral-500">Vendor</p><p className="font-medium">{v?.name}</p>{v?.address ? <p>{v.address}</p> : null}{v?.gstin ? <p>GSTIN {v.gstin}</p> : null}{v?.phone ? <p>{v.phone}</p> : null}</div>
        <div><p className="text-[12px] uppercase text-neutral-500">Deliver to</p><p>{p.ship_to ?? ctx.school.name}</p>{p.delivery_date ? <p>By {fmtDate(p.delivery_date)}</p> : null}</div>
      </section>
      <table className="w-full border-collapse text-[13px]">
        <thead><tr className="border-y border-black text-left"><th className="py-1.5">#</th><th>Item</th><th className="text-right">Quantity</th><th className="text-right">Rate</th><th className="text-right">GST</th><th className="text-right">Amount</th></tr></thead>
        <tbody>
          {lines.map((l) => <tr key={l.id} className="border-b border-neutral-300"><td className="py-1.5">{l.line_no}</td><td>{l.description}</td><td className="text-right">{qty(l.qty)} {l.unit}</td><td className="text-right">{money(l.rate)}</td><td className="text-right">{num(l.gst_percent)}%</td><td className="text-right">{money(num(l.amount) + num(l.tax))}</td></tr>)}
        </tbody>
        <tfoot>
          <tr><td colSpan={5} className="pt-2 text-right">Subtotal</td><td className="pt-2 text-right">{money(p.subtotal)}</td></tr>
          <tr><td colSpan={5} className="text-right">GST</td><td className="text-right">{money(p.tax_total)}</td></tr>
          <tr className="font-semibold"><td colSpan={5} className="text-right">Total</td><td className="text-right">{money(p.total)}</td></tr>
        </tfoot>
      </table>
      {(p.delivery_terms || p.payment_terms || p.note) && <section className="mt-4"><p className="text-[12px] uppercase text-neutral-500">Terms</p>{p.delivery_terms ? <p>{p.delivery_terms}</p> : null}{p.payment_terms ? <p>Payment: {p.payment_terms}</p> : null}{p.note ? <p>{p.note}</p> : null}</section>}
      <footer className="mt-16 flex justify-between"><p className="border-t border-black pt-1">Prepared by</p><p className="border-t border-black pt-1">Authorised signatory</p></footer>
    </main>
  );
}
