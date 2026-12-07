/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { purCtx, PUR_TABS, REQ_STATUS, REQ_TONE, STEP_STATUS, PO_STATUS, staffNames, num } from "@/lib/purchase/data";
import { SectionTabs, money, qty } from "@/lib/library/ui";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnDanger, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { fmtDate } from "@/lib/format";
import { purCall } from "../../purchase-actions";
import { CallForm, QuoteForm, RequestForm } from "@/lib/purchase/forms";

export const metadata = { title: "Purchase request" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const { ctx, ldb, access, levels, title, canWrite } = await purCtx();
  const o = ldb.schema("ops");
  const [rq, ln, st, qt, po, q] = await Promise.all([
    o.from("pur_request").select("*").eq("id", id).maybeSingle(),
    o.from("pur_request_line").select("*").eq("request_id", id).order("line_no"),
    o.from("pur_step").select("*").eq("request_id", id).order("seq"),
    o.from("pur_quote").select("*").eq("request_id", id).order("created_at"),
    o.from("pur_po").select("id, po_no, status").eq("request_id", id).order("created_at"),
    ldb.rpc("pur_my_queue"),
  ]);
  const r = rq.data as any;
  if (!r) notFound();
  const lines = (ln.data ?? []) as any[];
  const steps = (st.data ?? []) as any[];
  const quotes = (qt.data ?? []) as any[];
  const pos = (po.data ?? []) as any[];
  const myTurn = ((q.data ?? []) as unknown[]).map(Number).includes(id);
  const isMine = num(r.requested_by) === ctx.staff.id;
  const [names, ql, vn, stores, depts, items] = await Promise.all([
    staffNames(ldb, [r.requested_by]),
    quotes.length ? o.from("pur_quote_line").select("quote_id, request_line_id, rate").in("quote_id", quotes.map((x) => x.id)) : Promise.resolve({ data: [] as any[] }),
    access.reader ? o.from("pur_vendor").select("id, name, status").order("name").limit(2000) : Promise.resolve({ data: [] as any[] }),
    ldb.rpc("pur_my_stores"), ldb.from("department").select("id, name").order("name").limit(500), ldb.rpc("pur_item_list"),
  ]);
  const vendors = (vn.data ?? []) as any[];
  const vname = new Map(vendors.map((v) => [num(v.id), v.name]));
  const rates = new Map<string, number>();
  for (const l of (ql.data ?? []) as any[]) rates.set(`${l.quote_id}:${l.request_line_id}`, num(l.rate));
  const totals = quotes.map((x) => ({ ...x, total: Math.round(num(x.amount) * (1 + num(x.gst_percent) / 100) * 100) / 100 }));
  const lowest = totals.length ? Math.min(...totals.map((x) => x.total)) : 0;
  const rules = levels.rules;
  const desk = access.desk && canWrite;
  const open = r.status === "approved";
  const storeName = r.store_unit_id ? ctx.units.find((u) => u.id === num(r.store_unit_id))?.name : null;
  const chosen = totals.find((x) => x.id === r.chosen_quote_id);
  const reqLines = lines.map((l) => ({ id: num(l.id), description: l.description, qty: num(l.qty), unit: l.unit }));
  const word = levels.edition === "school" ? "Section, subject or office" : "Department";
  return (
    <>
      <PageHeader title={r.req_no ?? "Draft purchase request"} sub={`${storeName ?? r.dept_name}. Raised by ${names.get(num(r.requested_by)) ?? ""} on ${fmtDate(String(r.created_at).slice(0, 10))}.`}>
        <Status tone={REQ_TONE[r.status] ?? "off"}>{REQ_STATUS[r.status] ?? r.status}</Status>
      </PageHeader>
      <SectionTabs items={PUR_TABS} at="/inventory/requests" qs="" />
      <div className="grid gap-4">
        <Section title="The request" desc={r.purpose}>
          <Table head={[{ label: "Item" }, { label: "Quantity", right: true }, { label: "Estimated rate", right: true }, { label: "Estimate", right: true }]}>
            {lines.map((l) => (
              <tr key={l.id}>
                <td className={td}><span className="font-medium text-cx-text">{l.description}</span>{l.category ? <span className="block text-[12px] text-cx-muted">{l.category}</span> : null}</td>
                <td className={`${td} text-right tabular-nums`}>{qty(l.qty)} {l.unit}</td>
                <td className={`${td} text-right tabular-nums`}>{money(l.est_rate)}</td>
                <td className={`${td} text-right tabular-nums`}>{money(l.est_amount)}</td>
              </tr>
            ))}
            <tr><td className={`${td} font-medium text-cx-text`} colSpan={3}>Estimated total</td><td className={`${td} text-right font-medium tabular-nums text-cx-text`}>{money(r.est_total)}</td></tr>
          </Table>
          {r.needed_by ? <p className="px-5 pb-3 text-[13px] text-cx-muted">Needed by {fmtDate(r.needed_by)}.</p> : null}
          {r.decision_note ? <p className="px-5 pb-3 text-[13px] text-cx-muted">Note: {r.decision_note}</p> : null}
          {r.cancel_reason ? <p className="px-5 pb-3 text-[13px] text-cx-muted">Cancelled: {r.cancel_reason}</p> : null}
        </Section>

        {steps.length > 0 && (
          <Section title="Approval" desc={`${levels.edition === "school" ? "School" : levels.edition === "college" ? "College" : "University"} chain for this amount, copied when the request was sent.`}>
            <ol className="grid gap-2">
              {steps.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                  <span className="text-cx-text">{s.seq}. {title(s.level)}</span>
                  <span className="text-cx-muted">{STEP_STATUS[s.status] ?? s.status}{s.decided_name ? ` by ${s.decided_name}` : ""}{s.decided_at ? `, ${fmtDate(String(s.decided_at).slice(0, 10))}` : ""}{s.note ? `. ${s.note}` : ""}</span>
                </li>
              ))}
            </ol>
            {myTurn && canWrite && (
              <ActionForm action={purCall} className="mt-4 grid gap-2 border-t border-cx-line pt-4">
                <input type="hidden" name="fn" value="pur_request_decide" /><input type="hidden" name="a_p_id" value={id} /><input type="hidden" name="ok" value="Decision recorded." />
                <input type="hidden" name="a_p_decision" value="approve" />
                <div><label className={labelCls} htmlFor="dn">Note (needed to reject)</label><textarea id="dn" name="a_p_note" rows={2} maxLength={300} className={inputCls} /></div>
                <div className="flex gap-2"><Submit className={btnPrimary}>Approve</Submit>
                  <button name="a_p_decision" value="reject" className={btnDanger}>Reject</button></div>
              </ActionForm>
            )}
          </Section>
        )}

        {canWrite && isMine && r.status === "draft" && (
          <Section title="Draft" desc="Send it for approval when it is ready.">
            <div className="flex flex-wrap gap-2">
              <CallForm fn="pur_request_submit" fields={{ a_p_id: id }} ok="Sent for approval." submit="Send for approval" kind="primary" />
              <CallForm fn="pur_request_cancel" fields={{ a_p_id: id }} go="/inventory/requests" ok="Discarded." submit="Discard" kind="quiet" confirm="Discard this draft?" />
            </div>
            <details className="mt-4"><summary className="cursor-pointer text-[13.5px] font-medium text-cx-link">Change the request</summary>
              <div className="mt-3">
                <RequestForm
                  init={{ id, storeId: r.store_unit_id ? String(r.store_unit_id) : "", deptId: r.department_id ? String(r.department_id) : "", deptName: r.department_id || r.store_unit_id ? "" : r.dept_name, purpose: r.purpose, neededBy: r.needed_by ?? "",
                    lines: lines.map((l) => ({ itemId: l.item_id ? String(l.item_id) : "", description: l.description, unit: l.unit, category: l.category ?? "", qty: String(l.qty), rate: num(l.est_rate) ? String(l.est_rate) : "" })) }}
                  stores={(stores.data ?? []).map((s: any) => ({ id: Number(s.id), name: s.name }))} departments={(depts.data ?? []).map((d: any) => ({ id: Number(d.id), name: d.name }))}
                  items={(items.data ?? []).map((i: any) => ({ id: Number(i.id), store_unit_id: i.store_unit_id == null ? null : Number(i.store_unit_id), name: i.name, unit: i.unit, category: i.category }))} sectionWord={word} />
              </div>
            </details>
          </Section>
        )}
        {canWrite && (isMine || access.manage) && ["pending", "approved"].includes(r.status) && !pos.some((p) => p.status !== "cancelled") && (
          <Section title="Cancel this request">
            <CallForm fn="pur_request_cancel" fields={{ a_p_id: id }} go="/inventory/requests" ok="Cancelled." submit="Cancel the request" kind="quiet" confirm="Cancel this request?">
              <div><label className={labelCls} htmlFor="cr">Reason</label><input id="cr" name="a_p_reason" maxLength={300} className={`${inputCls} !w-72`} /></div>
            </CallForm>
          </Section>
        )}

        {access.reader && (open || r.status === "ordered" || quotes.length > 0) && (
          <Section title="Quotations" desc={r.est_total > rules.quote_above ? `Above ${money(rules.quote_above)} the rule is ${rules.quote_min} quotations.` : "The lowest quotation with GST is L1."}>
            {!totals.length ? <p className="text-[13.5px] text-cx-muted">No quotations yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13.5px]">
                  <thead><tr className="border-b border-cx-line text-left"><th className="px-3 py-2 text-[12.5px] font-medium text-cx-muted">Item</th>
                    {totals.map((x) => <th key={x.id} className="px-3 py-2 text-right text-[12.5px] font-medium text-cx-muted">{vname.get(num(x.vendor_id)) ?? ""}{x.total === lowest ? " (L1)" : ""}</th>)}</tr></thead>
                  <tbody className="divide-y divide-cx-line">
                    {lines.map((l) => <tr key={l.id}><td className="px-3 py-2">{l.description}<span className="block text-[12px] text-cx-muted">{qty(l.qty)} {l.unit}, estimated {money(l.est_rate)}</span></td>
                      {totals.map((x) => <td key={x.id} className="px-3 py-2 text-right tabular-nums">{rates.has(`${x.id}:${l.id}`) ? money(rates.get(`${x.id}:${l.id}`)) : "-"}</td>)}</tr>)}
                    <tr><td className="px-3 py-2">Amount</td>{totals.map((x) => <td key={x.id} className="px-3 py-2 text-right tabular-nums">{money(x.amount)}</td>)}</tr>
                    <tr><td className="px-3 py-2">GST</td>{totals.map((x) => <td key={x.id} className="px-3 py-2 text-right tabular-nums">{num(x.gst_percent)}%</td>)}</tr>
                    <tr><td className="px-3 py-2 font-medium text-cx-text">Total with GST</td>{totals.map((x) => <td key={x.id} className="px-3 py-2 text-right font-medium tabular-nums text-cx-text">{money(x.total)}</td>)}</tr>
                    <tr><td className="px-3 py-2">Delivery and terms</td>{totals.map((x) => <td key={x.id} className="px-3 py-2 text-right text-[12.5px]">{[x.delivery_days != null ? `${x.delivery_days} days` : null, x.valid_until ? `valid to ${fmtDate(x.valid_until)}` : null, x.terms].filter(Boolean).join(", ") || "-"}</td>)}</tr>
                    <tr><td className="px-3 py-2">Quotation</td>{totals.map((x) => <td key={x.id} className="px-3 py-2 text-right">{x.doc_url ? <a className="text-cx-link hover:underline" href={x.doc_url} target="_blank" rel="noopener noreferrer">Open</a> : "-"}</td>)}</tr>
                    {desk && open && !pos.some((p) => p.status !== "cancelled") && (
                      <tr><td className="px-3 py-2" />{totals.map((x) => (
                        <td key={x.id} className="px-3 py-2 text-right">
                          {x.id === r.chosen_quote_id ? <span className="text-[13px] font-medium text-cx-text">Chosen</span> : (
                            <CallForm fn="pur_quote_choose" fields={{ a_p_request: id, a_p_quote: x.id }} ok="Quotation chosen." submit="Choose" className="inline-flex flex-col items-end gap-1.5">
                              <input name="a_p_reason" maxLength={400} placeholder="Reason, if not L1" aria-label="Reason for choosing" className={`${inputCls} !w-44`} />
                            </CallForm>
                          )}
                          <div className="mt-1"><CallForm fn="pur_quote_delete" fields={{ a_p_id: x.id }} ok="Removed." submit="Remove" kind="quiet" confirm="Remove this quotation?" /></div>
                        </td>))}</tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {chosen && <p className="mt-3 text-[13px] text-cx-muted">Chosen: {vname.get(num(chosen.vendor_id))}, {money(chosen.total)}.{r.choice_reason ? ` Reason: ${r.choice_reason}` : ""}</p>}
            {desk && open && !pos.some((p) => p.status !== "cancelled") && (
              <details className="mt-4"><summary className="cursor-pointer text-[13.5px] font-medium text-cx-link">Add a quotation</summary>
                <div className="mt-3"><QuoteForm requestId={id} lines={reqLines} vendors={vendors.filter((v) => v.status === "active" && !quotes.some((x) => num(x.vendor_id) === num(v.id))).map((v) => ({ id: num(v.id), name: v.name }))} /></div>
              </details>
            )}
          </Section>
        )}

        {desk && open && chosen && !pos.some((p) => p.status !== "cancelled") && (
          <Section title="Purchase order" desc="Made from the chosen quotation. It is numbered when it is made.">
            <CallForm fn="pur_po_create" fields={{ }} go="/inventory/orders/{id}" ok="Order made. Check it, then issue it." submit="Make the purchase order" kind="primary" className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="o_request_id" value={id} />
              <div><label className={labelCls} htmlFor="po-dd">Delivery date</label><input id="po-dd" type="date" name="o_delivery_date" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="po-st">Ship to</label><input id="po-st" name="o_ship_to" maxLength={200} defaultValue={storeName ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="po-pt">Payment terms</label><input id="po-pt" name="o_payment_terms" maxLength={300} className={inputCls} /></div>
              <div className="sm:col-span-3"><label className={labelCls} htmlFor="po-dt">Delivery terms</label><input id="po-dt" name="o_delivery_terms" maxLength={400} className={inputCls} /></div>
            </CallForm>
          </Section>
        )}
        {pos.length > 0 && (
          <Section title="Orders">
            <ul className="grid gap-1.5 text-[13.5px]">{pos.map((p) => <li key={p.id}><Link className="font-medium text-cx-link hover:underline" href={`/inventory/orders/${p.id}`}>{p.po_no}</Link> <span className="text-cx-muted">{PO_STATUS[p.status] ?? p.status}</span></li>)}</ul>
          </Section>
        )}
        {!lines.length && <Empty>This request has no items.</Empty>}
      </div>
    </>
  );
}
