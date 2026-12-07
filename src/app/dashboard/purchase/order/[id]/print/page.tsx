import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { Card, Empty } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { getAccess, getPoPage } from "@/lib/data/purchase";
import { PrintButton } from "@/components/purchase/print-button";

// The purchase order as a printed page (or saved as PDF from the browser's print dialog). The app menu and header are hidden when printing.
export default async function PurchaseOrderPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/purchase");
  if (denied) return denied;
  const [session, { id }, access] = await Promise.all([getSession(), params, getAccess()]);
  const n = Number(id);
  const page = session && access.reader && Number.isInteger(n) && n > 0 ? await getPoPage(n) : null;
  if (!page) return <Card><Empty icon="overview" title="This order could not be found" /></Card>;
  const { po, vendor, lines } = page;
  const school = session?.school.name ?? page.school;
  return (
    <div className="print-area mx-auto max-w-3xl bg-white p-6 text-[13px] text-[#111] print:p-0">
      <div className="no-print mb-4 flex gap-2"><PrintButton /></div>
      <div className="border-b border-black pb-2 text-center">
        <p className="text-[18px] font-semibold">{school}</p>
        <p className="text-[14px] tracking-wide">PURCHASE ORDER</p>
        {po.status === "draft" && <p className="text-[12px]">Draft: not yet issued</p>}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-6">
        <div>
          <p className="font-semibold">To</p>
          <p>{po.vendorName}</p>
          {vendor?.address && <p>{vendor.address}</p>}
          {vendor?.gstin && <p>GSTIN {vendor.gstin}</p>}
          {vendor?.pan && <p>PAN {vendor.pan}</p>}
          {(vendor?.contactName || vendor?.phone) && <p>{[vendor.contactName, vendor.phone].filter(Boolean).join(", ")}</p>}
        </div>
        <div className="text-right">
          <p><span className="font-semibold">Order no.</span> {po.poNo}</p>
          <p><span className="font-semibold">Date</span> {fmtDay(po.poDate)}</p>
          <p><span className="font-semibold">Request</span> {po.reqNo}</p>
          {po.deliveryDate && <p><span className="font-semibold">Deliver by</span> {fmtDay(po.deliveryDate)}</p>}
        </div>
      </div>
      <table className="mt-4 w-full border-collapse">
        <thead><tr className="border-y border-black text-left"><th className="py-1">#</th><th>Item</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">GST</th><th className="text-right">Amount</th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-[#ccc]"><td className="py-1">{l.lineNo}</td><td>{l.description}</td><td className="text-right tabular-nums">{l.qty} {l.unit}</td><td className="text-right tabular-nums">{fmtMoney(l.rate)}</td><td className="text-right tabular-nums">{l.gstPercent}%</td><td className="text-right tabular-nums">{fmtMoney(l.amount)}</td></tr>
          ))}
          <tr><td colSpan={5} className="pt-2 text-right">Amount</td><td className="pt-2 text-right tabular-nums">{fmtMoney(po.subtotal)}</td></tr>
          <tr><td colSpan={5} className="text-right">GST</td><td className="text-right tabular-nums">{fmtMoney(po.taxTotal)}</td></tr>
          <tr><td colSpan={5} className="text-right font-semibold">Total</td><td className="text-right font-semibold tabular-nums">{fmtMoney(po.total)}</td></tr>
        </tbody>
      </table>
      <div className="mt-4 space-y-1">
        {po.shipTo && <p><span className="font-semibold">Deliver to:</span> {po.shipTo}</p>}
        {po.deliveryTerms && <p><span className="font-semibold">Delivery terms:</span> {po.deliveryTerms}</p>}
        {po.paymentTerms && <p><span className="font-semibold">Payment terms:</span> {po.paymentTerms}</p>}
        {po.note && <p><span className="font-semibold">Note:</span> {po.note}</p>}
        <p className="text-[12px]">Please quote the order number on the challan and the bill. Goods are accepted after inspection.</p>
      </div>
      <div className="grid grid-cols-2 gap-8 pt-14 text-center text-[12px]"><p className="border-t border-black pt-1">Purchase officer</p><p className="border-t border-black pt-1">Authorised signatory</p></div>
    </div>
  );
}
