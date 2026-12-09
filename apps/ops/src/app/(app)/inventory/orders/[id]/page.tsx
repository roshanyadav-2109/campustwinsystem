/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { purCtx, PUR_TABS, PO_STATUS, PO_TONE, staffNames, num } from "@/lib/purchase/data";
import { SectionTabs, money, qty } from "@/lib/library/ui";
import { PageHeader, Section, Table, td, inputCls, labelCls, btnGhost, Status } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { CallForm, GrnForm } from "@/lib/purchase/forms";

export const metadata = { title: "Purchase order" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const { ldb, access, canWrite } = await purCtx();
  if (!access.reader) notFound();
  const o = ldb.schema("ops");
  const { data: p } = await o.from("pur_po").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();
  const [ln, gr, vn, rq, bs] = await Promise.all([
    o.from("pur_po_line").select("*").eq("po_id", id).order("line_no"), o.from("pur_grn").select("*").eq("po_id", id).order("created_at"),
    o.from("pur_vendor").select("name, gstin, phone, email").eq("id", p.vendor_id).maybeSingle(), o.from("pur_request").select("id, req_no, dept_name, store_unit_id").eq("id", p.request_id).maybeSingle(),
    ldb.rpc("pur_bill_status", { p_po_ids: [id] }),
  ]);
  const lines = (ln.data ?? []) as any[];
  const grns = (gr.data ?? []) as any[];
  const gl = grns.length ? await o.from("pur_grn_line").select("grn_id, po_line_id, accepted_qty, rejected_qty, remarks").in("grn_id", grns.map((g) => g.id)) : { data: [] as any[] };
  const names = await staffNames(ldb, grns.map((g) => g.received_by));
  const desc = new Map(lines.map((l) => [num(l.id), l.description]));
  const bill = ((bs.data ?? []) as any[])[0];
  const desk = access.desk && canWrite;
  const due = lines.map((l) => ({ id: num(l.id), description: l.description, unit: l.unit, due: Math.round((num(l.qty) - num(l.received_qty)) * 100) / 100, itemId: l.item_id == null ? null : num(l.item_id) })).filter((l) => l.due > 0);
  return (
    <>
      <PageHeader title={p.po_no} sub={`${vn.data?.name ?? ""}. For request ${rq.data?.req_no ?? ""}.`}>
        <Status tone={PO_TONE[p.status] ?? "off"}>{PO_STATUS[p.status] ?? p.status}</Status>
        <Link href={`/print/po/${id}`} target="_blank" className={btnGhost}>Print</Link>
      </PageHeader>
      <SectionTabs items={PUR_TABS} at="/inventory/orders" qs="" />
      <div className="grid gap-4">
        <Section flush>
          <Table head={[{ label: "Item" }, { label: "Ordered", right: true }, { label: "Rate", right: true }, { label: "GST", right: true }, { label: "Amount", right: true }, { label: "Received", right: true }]}>
            {lines.map((l) => (
              <tr key={l.id}>
                <td className={td}><span className="font-medium text-cx-text">{l.description}</span></td>
                <td className={`${td} text-right tabular-nums`}>{qty(l.qty)} {l.unit}</td>
                <td className={`${td} text-right tabular-nums`}>{money(l.rate)}</td>
                <td className={`${td} text-right tabular-nums`}>{num(l.gst_percent)}%</td>
                <td className={`${td} text-right tabular-nums`}>{money(l.amount)}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(l.received_qty)}{num(l.rejected_qty) ? <span className="block text-[12px] text-cx-muted">{qty(l.rejected_qty)} rejected</span> : null}</td>
              </tr>
            ))}
            <tr><td className={`${td} font-medium text-cx-text`} colSpan={4}>Total with GST</td><td className={`${td} text-right font-medium tabular-nums text-cx-text`}>{money(p.total)}</td><td className={td} /></tr>
          </Table>
          <p className="px-5 pb-3 text-[13px] text-cx-muted">Subtotal {money(p.subtotal)}, GST {money(p.tax_total)}.{p.delivery_date ? ` Delivery by ${fmtDate(p.delivery_date)}.` : ""}{p.ship_to ? ` Ship to ${p.ship_to}.` : ""}{p.delivery_terms ? ` ${p.delivery_terms}` : ""}{p.payment_terms ? ` Payment: ${p.payment_terms}.` : ""}</p>
        </Section>

        {desk && p.status === "draft" && (
          <Section title="This order is a draft">
            <div className="flex flex-wrap gap-3">
              <CallForm fn="pur_po_issue" fields={{ a_p_id: id }} ok="Order issued." submit="Issue the order" kind="primary" />
              <CallForm fn="pur_po_cancel" fields={{ a_p_id: id }} go="/inventory/orders" ok="Order cancelled." submit="Cancel the order" kind="quiet" confirm="Cancel this order?">
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason for cancelling <input name="a_p_reason" required maxLength={300} placeholder="Why" aria-label="Reason for cancelling" className={`${inputCls} !w-56`} /></label>
              </CallForm>
            </div>
          </Section>
        )}
        {desk && ["issued", "partly_received"].includes(p.status) && due.length > 0 && (
          <Section title="Receive goods" desc="Partial receipts are allowed. The accepted quantity goes into the store.">
            <GrnForm poId={id} lines={due} />
          </Section>
        )}
        {desk && ["issued", "partly_received"].includes(p.status) && !grns.length && (
          <Section title="Cancel the order">
            <CallForm fn="pur_po_cancel" fields={{ a_p_id: id }} go="/inventory/orders" ok="Order cancelled." submit="Cancel the order" kind="quiet" confirm="Cancel this order?">
              <div><label className={labelCls} htmlFor="po-cr">Why</label><input id="po-cr" name="a_p_reason" required maxLength={300} className={`${inputCls} !w-72`} /></div>
            </CallForm>
          </Section>
        )}
        {desk && p.status === "partly_received" && (
          <Section title="The rest will not come">
            <CallForm fn="pur_po_close_short" fields={{ a_p_id: id }} ok="Order closed with what was received." submit="Close the order short" kind="quiet" confirm="Close this order with goods still due?">
              <div><label className={labelCls} htmlFor="po-cs">Why</label><input id="po-cs" name="a_p_reason" required maxLength={300} className={`${inputCls} !w-72`} /></div>
            </CallForm>
          </Section>
        )}
        {grns.length > 0 && (
          <Section title="Goods received">
            {grns.map((g) => (
              <div key={g.id} className="mb-3 last:mb-0">
                <p className="text-[13.5px] font-medium text-cx-text">{g.grn_no} <span className="font-normal text-cx-muted">{fmtDate(g.received_on)}{g.challan_no ? `, challan ${g.challan_no}` : ""}{names.get(num(g.received_by)) ? `, by ${names.get(num(g.received_by))}` : ""}</span></p>
                <ul className="text-[13px] text-cx-text-2">
                  {((gl.data ?? []) as any[]).filter((x) => x.grn_id === g.id).map((x, i) => <li key={i}>{desc.get(num(x.po_line_id))}: {qty(x.accepted_qty)} accepted{num(x.rejected_qty) ? `, ${qty(x.rejected_qty)} rejected` : ""}{x.remarks ? ` (${x.remarks})` : ""}</li>)}
                </ul>
              </div>
            ))}
          </Section>
        )}
        <Section title="Vendor bill" desc="Bills and payment are kept in Eternity Finance.">
          <p className="text-[13.5px] text-cx-text-2">{bill ? `${bill.bills} bill${bill.bills === 1 ? "" : "s"} recorded in Finance: ${money(bill.billed)} billed, ${money(bill.paid)} paid.` : "No bill is recorded in Finance yet. Finance records the vendor's bill against this order when it arrives."}</p>
        </Section>
      </div>
    </>
  );
}
