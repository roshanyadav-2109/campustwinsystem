"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Card, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { purchaseCall } from "@/app/dashboard/purchase/actions";
import {
  LEVEL, LEVELS, type Issue, type Item, type Level, type Po, type PoLine, type Quote, type ReqLine, type Reorder, type Request, type Rules, type Slab, type Vendor,
} from "@/lib/data/purchase";

type Msg = { ok: boolean; text: string } | null;
const money = (n: number) => fmtMoney(n);
const day = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

function useAct() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; id?: number; message?: string; error?: string }>, after?: (id?: number) => void) => {
    setMsg(null);
    start(async () => {
      const r = await fn();
      if (r.ok) { setMsg(r.message ? { ok: true, text: r.message } : null); after?.(r.id); } else setMsg({ ok: false, text: r.error ?? "That could not be saved. Try again." });
    });
  };
  return { msg, setMsg, pending, run };
}
const Say = ({ msg }: { msg: Msg }) => (msg ? <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div> : null);
const call = (fn: string, args: Record<string, unknown>) => purchaseCall(fn, args);

// ---------------------------------------------------------------------------------------------------------------- request
export type LineInput = { itemId: string; description: string; unit: string; category: string; qty: string; rate: string };
export type RequestInput = { id?: number; deptId: string; deptName: string; purpose: string; neededBy: string; lines: LineInput[] };
const blankLine = (): LineInput => ({ itemId: "", description: "", unit: "piece", category: "", qty: "", rate: "" });
export const blankRequest = (): RequestInput => ({ deptId: "", deptName: "", purpose: "", neededBy: "", lines: [blankLine()] });
export const fromRequest = (r: Request, lines: ReqLine[]): RequestInput => ({
  id: r.id, deptId: r.deptId ? String(r.deptId) : "", deptName: r.deptId ? "" : r.deptName, purpose: r.purpose, neededBy: r.neededBy ?? "",
  lines: lines.map((l) => ({ itemId: l.itemId ? String(l.itemId) : "", description: l.description, unit: l.unit, category: l.category ?? "", qty: String(l.qty), rate: l.estRate ? String(l.estRate) : "" })),
});
const payload = (f: RequestInput) => ({
  id: f.id ?? null, department_id: f.deptId || null, dept_name: f.deptName, purpose: f.purpose, needed_by: f.neededBy || null,
  lines: f.lines.filter((l) => l.itemId || l.description.trim() || l.qty).map((l) => ({ item_id: l.itemId || null, description: l.description, unit: l.unit, category: l.category, qty: l.qty, est_rate: l.rate || 0 })),
});

export function RequestForm({ init, departments, items, onDone }: { init: RequestInput; departments: { id: number; name: string }[]; items: Item[]; onDone?: () => void }) {
  const uid = useId();
  const router = useRouter();
  const [f, setF] = useState(init);
  const { msg, setMsg, pending, run } = useAct();
  const set = (k: keyof RequestInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setLine = (i: number, k: keyof LineInput, v: string) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  const pick = (i: number, id: string) => setF((x) => ({
    ...x, lines: x.lines.map((l, j) => {
      if (j !== i) return l;
      const it = items.find((m) => String(m.id) === id);
      return it ? { ...l, itemId: id, description: it.name, unit: it.unit, category: it.category ?? "" } : { ...l, itemId: "" };
    }),
  }));
  const total = f.lines.reduce((n, l) => n + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const save = (send: boolean) => {
    if (f.neededBy && !day(f.neededBy)) { setMsg({ ok: false, text: "Check the needed-by date." }); return; }
    run(async () => {
      const r = await call("pur_request_save", { p: payload(f) });
      if (!r.ok || !send) return r;
      const s = await call("pur_request_submit", { p_id: r.id });
      return s.ok ? { ok: true as const, id: r.id } : { ok: false as const, error: `Saved as a draft, but not sent: ${s.error}` };
    }, (id) => { onDone?.(); if (id) router.push(`/dashboard/purchase/request/${id}`); });
  };
  return (
    <div className="rounded-[8px] border border-[var(--ct-line)] p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Fld label="Department" htmlFor={`${uid}-d`}>
          <Select id={`${uid}-d`} value={f.deptId} onChange={set("deptId")}><option value="">Other (type below)</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        </Fld>
        {!f.deptId && <Fld label="Section or department name" htmlFor={`${uid}-dn`}><Input id={`${uid}-dn`} value={f.deptName} maxLength={80} onChange={set("deptName")} /></Fld>}
        <Fld label="Needed by" htmlFor={`${uid}-nb`}><Input id={`${uid}-nb`} type="date" value={f.neededBy} onChange={set("neededBy")} /></Fld>
        <Fld label="What it is needed for" htmlFor={`${uid}-p`} className="sm:col-span-3"><Textarea id={`${uid}-p`} rows={2} maxLength={500} value={f.purpose} onChange={set("purpose")} /></Fld>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {f.lines.map((l, i) => (
          <div key={i} className="grid gap-2 rounded-[6px] border border-[var(--ct-line)] p-3 sm:grid-cols-12">
            <Fld label="From the stock list" className="sm:col-span-3">
              <Select aria-label={`Item ${i + 1} from the stock list`} value={l.itemId} onChange={(e) => pick(i, e.target.value)}><option value="">Not in stock list</option>{items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
            </Fld>
            <Fld label="Item" className="sm:col-span-3"><Input aria-label={`Item ${i + 1} name`} value={l.description} maxLength={120} onChange={(e) => setLine(i, "description", e.target.value)} /></Fld>
            <Fld label="Unit" className="sm:col-span-1"><Input aria-label={`Item ${i + 1} unit`} value={l.unit} maxLength={20} onChange={(e) => setLine(i, "unit", e.target.value)} /></Fld>
            <Fld label="Quantity" className="sm:col-span-1"><Input aria-label={`Item ${i + 1} quantity`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} /></Fld>
            <Fld label="Estimated rate" className="sm:col-span-2"><Input aria-label={`Item ${i + 1} estimated rate`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, "rate", e.target.value)} /></Fld>
            <div className="flex items-end sm:col-span-2">{f.lines.length > 1 && <Btn size={28} kind="quiet" onClick={() => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}>Remove</Btn>}</div>
          </div>
        ))}
        {f.lines.length < 60 && <div><Btn size={28} onClick={() => setF((x) => ({ ...x, lines: [...x.lines, blankLine()] }))}>Add an item</Btn></div>}
      </div>
      <p className="ct-meta mt-3">Estimated total {money(total)}. The estimate decides who approves it.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn kind="primary" disabled={pending} onClick={() => save(true)}>{pending ? "Saving" : "Send for approval"}</Btn>
        <Btn disabled={pending} onClick={() => save(false)}>Save as draft</Btn>
        {onDone && <Btn kind="quiet" disabled={pending} onClick={onDone}>Cancel</Btn>}
      </div>
      <Say msg={msg} />
    </div>
  );
}

export function NewRequest({ departments, items }: { departments: { id: number; name: string }[]; items: Item[] }) {
  const [open, setOpen] = useState(false);
  return open ? <RequestForm init={blankRequest()} departments={departments} items={items} onDone={() => setOpen(false)} /> : <div><Btn kind="primary" onClick={() => setOpen(true)}>New purchase request</Btn></div>;
}

// ---------------------------------------------------------------------------------------------------------------- decide, submit, cancel
export function RequestActions({ r, mine, myTurn }: { r: Request; mine: boolean; myTurn: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const { msg, pending, run } = useAct();
  return (
    <div className="flex flex-col gap-3">
      {myTurn && (
        <div className="flex flex-col gap-2">
          <Fld label="Note (needed to reject)"><Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
          <div className="flex gap-2">
            <Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_request_decide", { p_id: r.id, p_decision: "approve", p_note: note }), () => router.refresh())}>Approve</Btn>
            <Btn kind="danger" disabled={pending} onClick={() => run(() => call("pur_request_decide", { p_id: r.id, p_decision: "reject", p_note: note }), () => router.refresh())}>Reject</Btn>
          </div>
        </div>
      )}
      {mine && r.status === "draft" && (
        <div className="flex gap-2">
          <Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_request_submit", { p_id: r.id }), () => router.refresh())}>Send for approval</Btn>
          <Btn kind="quiet" disabled={pending} onClick={() => run(() => call("pur_request_cancel", { p_id: r.id }), () => router.refresh())}>Discard</Btn>
        </div>
      )}
      {mine && (r.status === "pending" || r.status === "approved") && (
        <div className="flex flex-wrap items-end gap-2">
          <Fld label="Reason for cancelling"><Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Fld>
          <Btn kind="danger" disabled={pending} onClick={() => run(() => call("pur_request_cancel", { p_id: r.id, p_reason: note }), () => router.refresh())}>Cancel request</Btn>
        </div>
      )}
      <Say msg={msg} />
    </div>
  );
}

export function EditRequest({ r, lines, departments, items }: { r: Request; lines: ReqLine[]; departments: { id: number; name: string }[]; items: Item[] }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return open
    ? <RequestForm init={fromRequest(r, lines)} departments={departments} items={items} onDone={() => { setOpen(false); router.refresh(); }} />
    : <Btn onClick={() => setOpen(true)}>Edit the request</Btn>;
}

// ---------------------------------------------------------------------------------------------------------------- quotations and order
export function QuoteSection({ r, lines, quotes, vendors, rules, canDesk, locked, hasPo }: {
  r: Request; lines: ReqLine[]; quotes: Quote[]; vendors: Vendor[]; rules: Rules; canDesk: boolean; locked: boolean; hasPo: boolean;
}) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [adding, setAdding] = useState<{ id?: number; vendorId: string; gst: string; terms: string; days: string; valid: string; url: string; note: string; rates: Record<number, string> } | null>(null);
  const [reason, setReason] = useState("");
  const [po, setPo] = useState({ delivery: "", terms: "", pay: "", ship: "", note: "" });
  const lowest = quotes.length ? Math.min(...quotes.map((q) => q.total)) : 0;
  const needsMore = r.estTotal > rules.quoteAbove && quotes.length < rules.quoteMin;
  const open = (q?: Quote) => setAdding(q
    ? { id: q.id, vendorId: String(q.vendorId), gst: String(q.gstPercent), terms: q.terms ?? "", days: q.deliveryDays != null ? String(q.deliveryDays) : "", valid: q.validUntil ?? "", url: q.docUrl ?? "", note: q.note ?? "", rates: Object.fromEntries(lines.map((l) => [l.id, String(q.rates[l.id] ?? "")])) }
    : { vendorId: "", gst: "18", terms: "", days: "", valid: "", url: "", note: "", rates: Object.fromEntries(lines.map((l) => [l.id, ""])) });
  const saveQuote = () => {
    if (!adding) return;
    run(() => call("pur_quote_save", { p: {
      id: adding.id ?? null, request_id: r.id, vendor_id: adding.vendorId || null, gst_percent: adding.gst || 0, terms: adding.terms, delivery_days: adding.days || null, valid_until: adding.valid || null,
      doc_url: adding.url, note: adding.note, rates: lines.map((l) => ({ line_id: l.id, rate: adding.rates[l.id] || null })),
    } }), () => { setAdding(null); router.refresh(); });
  };
  const active = vendors.filter((v) => v.status === "active" && (!quotes.some((q) => q.vendorId === v.id) || (adding?.id && String(v.id) === adding.vendorId)));
  const chosen = quotes.find((q) => q.id === r.chosenQuoteId);
  return (
    <Card title="Quotations" meta={r.estTotal > rules.quoteAbove ? `Above ${money(rules.quoteAbove)} the rule is ${rules.quoteMin} quotations` : "Lowest quotation (including GST) is L1"}>
      {quotes.length === 0 ? <p className="ct-meta py-2">No quotations yet.</p> : (
        <div className="overflow-x-auto">
          <table className="ct-table mt-2">
            <thead><tr><th>Item</th>{quotes.map((q) => <th key={q.id} className="text-right">{q.vendorName}{q.total === lowest ? " (L1)" : ""}</th>)}</tr></thead>
            <tbody>
              {lines.map((l) => <tr key={l.id}><td>{l.description}<div className="ct-meta">{l.qty} {l.unit}, estimated {money(l.estRate)}</div></td>{quotes.map((q) => <td key={q.id} className="text-right tabular-nums">{q.rates[l.id] != null ? money(q.rates[l.id]) : "-"}</td>)}</tr>)}
              <tr><td>Amount</td>{quotes.map((q) => <td key={q.id} className="text-right tabular-nums">{money(q.amount)}</td>)}</tr>
              <tr><td>GST</td>{quotes.map((q) => <td key={q.id} className="text-right tabular-nums">{q.gstPercent}%</td>)}</tr>
              <tr><td className="font-medium">Total with GST</td>{quotes.map((q) => <td key={q.id} className="text-right font-medium tabular-nums">{money(q.total)}</td>)}</tr>
              <tr><td>Delivery and terms</td>{quotes.map((q) => <td key={q.id} className="text-right text-[12px]">{[q.deliveryDays != null ? `${q.deliveryDays} days` : null, q.validUntil ? `valid to ${fmtDay(q.validUntil)}` : null, q.terms].filter(Boolean).join(", ") || "-"}</td>)}</tr>
              <tr><td>Quotation</td>{quotes.map((q) => <td key={q.id} className="text-right">{q.docUrl ? <a className="ct-more" href={q.docUrl} target="_blank" rel="noopener noreferrer">Open</a> : "-"}</td>)}</tr>
              {canDesk && !locked && <tr><td /> {quotes.map((q) => (
                <td key={q.id} className="text-right">
                  <div className="flex justify-end gap-1">
                    <Btn size={28} kind={q.id === r.chosenQuoteId ? "quiet" : "secondary"} disabled={pending || q.id === r.chosenQuoteId} onClick={() => run(() => call("pur_quote_choose", { p_request: r.id, p_quote: q.id, p_reason: reason }), () => router.refresh())}>{q.id === r.chosenQuoteId ? "Chosen" : "Choose"}</Btn>
                    <Btn size={28} kind="quiet" onClick={() => open(q)}>Edit</Btn>
                    <Btn size={28} kind="quiet" disabled={pending} onClick={() => run(() => call("pur_quote_delete", { p_id: q.id }), () => router.refresh())}>Remove</Btn>
                  </div>
                </td>))}</tr>}
            </tbody>
          </table>
        </div>
      )}
      {chosen && <p className="ct-meta mt-2">Chosen: {chosen.vendorName}, {money(chosen.total)}{r.choiceReason ? `. Reason: ${r.choiceReason}` : ""}</p>}
      {needsMore && !locked && <p className="ct-meta mt-2">Only {quotes.length} of {rules.quoteMin} quotations taken: give a reason when you choose.</p>}
      {canDesk && !locked && quotes.length > 0 && <div className="mt-3"><Fld label="Reason (if not L1, or fewer quotations than the rule)"><Input value={reason} maxLength={400} onChange={(e) => setReason(e.target.value)} /></Fld></div>}
      {canDesk && !locked && (adding ? (
        <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Fld label="Vendor"><Select value={adding.vendorId} disabled={!!adding.id} onChange={(e) => setAdding({ ...adding, vendorId: e.target.value })}><option value="">Choose a vendor</option>{(adding.id ? vendors : active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Fld>
            <Fld label="GST percent"><Input inputMode="decimal" value={adding.gst} onChange={(e) => setAdding({ ...adding, gst: e.target.value })} /></Fld>
            <Fld label="Delivery in (days)"><Input inputMode="numeric" value={adding.days} onChange={(e) => setAdding({ ...adding, days: e.target.value })} /></Fld>
            <Fld label="Valid until"><Input type="date" value={adding.valid} onChange={(e) => setAdding({ ...adding, valid: e.target.value })} /></Fld>
            <Fld label="Quotation link (https)" className="sm:col-span-2"><Input value={adding.url} maxLength={500} onChange={(e) => setAdding({ ...adding, url: e.target.value })} /></Fld>
            <Fld label="Terms" className="sm:col-span-3"><Input value={adding.terms} maxLength={500} onChange={(e) => setAdding({ ...adding, terms: e.target.value })} /></Fld>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {lines.map((l) => <Fld key={l.id} label={`${l.description}, ${l.qty} ${l.unit}: rate before GST`}><Input inputMode="decimal" value={adding.rates[l.id] ?? ""} onChange={(e) => setAdding({ ...adding, rates: { ...adding.rates, [l.id]: e.target.value } })} /></Fld>)}
          </div>
          <div className="mt-3 flex gap-2"><Btn kind="primary" disabled={pending} onClick={saveQuote}>{pending ? "Saving" : "Save quotation"}</Btn><Btn kind="quiet" onClick={() => setAdding(null)}>Cancel</Btn></div>
        </div>
      ) : <div className="mt-3"><Btn onClick={() => open()}>Add a quotation</Btn></div>)}
      {canDesk && !hasPo && r.status === "approved" && chosen && (
        <div className="mt-4 rounded-[8px] border border-[var(--ct-line)] p-4">
          <h3 className="mb-2 text-[14px] font-medium">Make the purchase order</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Fld label="Delivery date"><Input type="date" value={po.delivery} onChange={(e) => setPo({ ...po, delivery: e.target.value })} /></Fld>
            <Fld label="Deliver to"><Input value={po.ship} maxLength={200} onChange={(e) => setPo({ ...po, ship: e.target.value })} /></Fld>
            <Fld label="Payment terms"><Input value={po.pay} maxLength={300} onChange={(e) => setPo({ ...po, pay: e.target.value })} /></Fld>
            <Fld label="Delivery terms" className="sm:col-span-2"><Input value={po.terms} maxLength={400} onChange={(e) => setPo({ ...po, terms: e.target.value })} /></Fld>
            <Fld label="Note"><Input value={po.note} maxLength={400} onChange={(e) => setPo({ ...po, note: e.target.value })} /></Fld>
          </div>
          <div className="mt-3"><Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_po_create", { p: { request_id: r.id, delivery_date: po.delivery || null, delivery_terms: po.terms, payment_terms: po.pay, ship_to: po.ship, note: po.note } }), (id) => { if (id) router.push(`/dashboard/purchase/order/${id}`); })}>Make the order</Btn></div>
        </div>
      )}
      <Say msg={msg} />
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------- order, receipt, bills
export function PoActions({ po }: { po: Po }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const { msg, pending, run } = useAct();
  const after = () => router.refresh();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        {po.status === "draft" && <Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_po_issue", { p_id: po.id }), after)}>Issue the order</Btn>}
        {(po.status === "draft" || po.status === "issued" || po.status === "partly_received") && (
          <>
            <Fld label={po.status === "partly_received" ? "Reason for closing short" : "Reason for cancelling"}><Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></Fld>
            {po.status === "partly_received"
              ? <Btn disabled={pending} onClick={() => run(() => call("pur_po_close_short", { p_id: po.id, p_reason: reason }), after)}>Close, the rest will not come</Btn>
              : <Btn kind="danger" disabled={pending} onClick={() => run(() => call("pur_po_cancel", { p_id: po.id, p_reason: reason }), after)}>Cancel the order</Btn>}
          </>
        )}
      </div>
      <Say msg={msg} />
    </div>
  );
}

export function ReceiveForm({ po, lines, items }: { po: Po; lines: PoLine[]; items: Item[] }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const due = lines.filter((l) => l.received < l.qty);
  const [f, setF] = useState<{ on: string; challan: string; remarks: string; rows: Record<number, { acc: string; rej: string; rem: string; item: string; name: string }> }>({
    on: "", challan: "", remarks: "", rows: Object.fromEntries(due.map((l) => [l.id, { acc: "", rej: "", rem: "", item: "", name: l.description }])),
  });
  const setRow = (id: number, k: "acc" | "rej" | "rem" | "item" | "name", v: string) => setF((x) => ({ ...x, rows: { ...x.rows, [id]: { ...x.rows[id], [k]: v } } }));
  if (due.length === 0) return null;
  const submit = () => run(() => call("pur_grn_create", { p: {
    po_id: po.id, received_on: f.on || null, challan_no: f.challan, remarks: f.remarks,
    lines: due.map((l) => ({ po_line_id: l.id, accepted: f.rows[l.id].acc || 0, rejected: f.rows[l.id].rej || 0, remarks: f.rows[l.id].rem, item_id: f.rows[l.id].item || null, new_item_name: f.rows[l.id].name })).filter((l) => Number(l.accepted) > 0 || Number(l.rejected) > 0),
  } }), () => router.refresh());
  return (
    <Card title="Receive goods" meta="Accepted goods go into the store's stock. Rejected goods stay due from the vendor.">
      <div className="mt-2 flex flex-col gap-2">
        {due.map((l) => (
          <div key={l.id} className="grid gap-2 rounded-[6px] border border-[var(--ct-line)] p-3 sm:grid-cols-12">
            <div className="sm:col-span-4"><div className="text-[13px] font-medium">{l.description}</div><div className="ct-meta">{l.qty - l.received} {l.unit} still due of {l.qty}</div></div>
            <Fld label="Accepted" className="sm:col-span-2"><Input aria-label={`${l.description} accepted`} inputMode="decimal" value={f.rows[l.id].acc} onChange={(e) => setRow(l.id, "acc", e.target.value)} /></Fld>
            <Fld label="Rejected" className="sm:col-span-2"><Input aria-label={`${l.description} rejected`} inputMode="decimal" value={f.rows[l.id].rej} onChange={(e) => setRow(l.id, "rej", e.target.value)} /></Fld>
            <Fld label="Inspection remarks" className="sm:col-span-4"><Input aria-label={`${l.description} remarks`} maxLength={300} value={f.rows[l.id].rem} onChange={(e) => setRow(l.id, "rem", e.target.value)} /></Fld>
            {!l.itemId && (
              <>
                <Fld label="Stock item" className="sm:col-span-6"><Select aria-label={`${l.description} stock item`} value={f.rows[l.id].item} onChange={(e) => setRow(l.id, "item", e.target.value)}><option value="">New stock item (named below)</option>{items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Fld>
                {!f.rows[l.id].item && <Fld label="New item name" className="sm:col-span-6"><Input aria-label={`${l.description} new item name`} maxLength={80} value={f.rows[l.id].name} onChange={(e) => setRow(l.id, "name", e.target.value)} /></Fld>}
              </>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Fld label="Received on"><Input type="date" value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} /></Fld>
        <Fld label="Vendor challan number"><Input value={f.challan} maxLength={60} onChange={(e) => setF({ ...f, challan: e.target.value })} /></Fld>
        <Fld label="Remarks"><Input value={f.remarks} maxLength={400} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Fld>
      </div>
      <div className="mt-3"><Btn kind="primary" disabled={pending} onClick={submit}>{pending ? "Saving" : "Record the receipt"}</Btn></div>
      <Say msg={msg} />
    </Card>
  );
}

export function BillForm({ poId, total }: { poId: number; total: number }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [f, setF] = useState({ no: "", date: "", amount: String(total || "") });
  return (
    <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <Fld label="Vendor bill number"><Input value={f.no} maxLength={60} onChange={(e) => setF({ ...f, no: e.target.value })} /></Fld>
        <Fld label="Bill date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Fld>
        <Fld label="Amount"><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Fld>
        <div className="flex items-end"><Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_bill_save", { p: { po_id: poId, bill_no: f.no, bill_date: f.date, amount: f.amount } }), () => { setF({ no: "", date: "", amount: "" }); router.refresh(); })}>Record the bill</Btn></div>
      </div>
      <Say msg={msg} />
    </div>
  );
}

export function PayBill({ id }: { id: number }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [f, setF] = useState({ ref: "", on: "" });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Fld label="Payment reference"><Input value={f.ref} maxLength={80} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Fld>
      <Fld label="Paid on"><Input type="date" value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} /></Fld>
      <Btn size={28} disabled={pending} onClick={() => run(() => call("pur_bill_pay", { p_id: id, p_reference: f.ref, p_paid_on: f.on || null }), () => router.refresh())}>Mark paid</Btn>
      <Say msg={msg} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- vendors
type VForm = { id?: number; name: string; gstin: string; pan: string; contact: string; phone: string; email: string; address: string; categories: string };
const blankVendor = (): VForm => ({ name: "", gstin: "", pan: "", contact: "", phone: "", email: "", address: "", categories: "" });
export function VendorsPanel({ vendors, canEdit }: { vendors: Vendor[]; canEdit: boolean }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [f, setF] = useState<VForm | null>(null);
  const [reason, setReason] = useState<Record<number, string>>({});
  const set = (k: keyof VForm) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => (x ? { ...x, [k]: e.target.value } : x));
  return (
    <div className="flex flex-col gap-4">
      {canEdit && (f ? (
        <div className="rounded-[8px] border border-[var(--ct-line)] p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Fld label="Vendor name" className="sm:col-span-2"><Input value={f.name} maxLength={120} onChange={set("name")} /></Fld>
            <Fld label="Categories (comma separated)"><Input value={f.categories} onChange={set("categories")} /></Fld>
            <Fld label="GSTIN"><Input value={f.gstin} maxLength={15} onChange={set("gstin")} /></Fld>
            <Fld label="PAN"><Input value={f.pan} maxLength={10} onChange={set("pan")} /></Fld>
            <Fld label="Contact person"><Input value={f.contact} maxLength={80} onChange={set("contact")} /></Fld>
            <Fld label="Phone"><Input value={f.phone} maxLength={30} onChange={set("phone")} /></Fld>
            <Fld label="Email"><Input value={f.email} maxLength={120} onChange={set("email")} /></Fld>
            <Fld label="Address"><Input value={f.address} maxLength={300} onChange={set("address")} /></Fld>
          </div>
          <div className="mt-3 flex gap-2">
            <Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_vendor_save", { p: { id: f.id ?? null, name: f.name, gstin: f.gstin, pan: f.pan, contact_name: f.contact, phone: f.phone, email: f.email, address: f.address, categories: f.categories.split(",").map((x) => x.trim()).filter(Boolean) } }), () => { setF(null); router.refresh(); })}>{pending ? "Saving" : "Save vendor"}</Btn>
            <Btn kind="quiet" onClick={() => setF(null)}>Cancel</Btn>
          </div>
        </div>
      ) : <div><Btn kind="primary" onClick={() => setF(blankVendor())}>New vendor</Btn></div>)}
      <Say msg={msg} />
      {vendors.length === 0 ? <Card><p className="ct-meta">No vendors yet.</p></Card> : (
        <Card flush>
          <table className="ct-table">
            <thead><tr><th>Vendor</th><th>GSTIN, PAN</th><th>Contact</th><th>Categories</th><th>Standing</th>{canEdit && <th />}</tr></thead>
            <tbody>{vendors.map((v) => (
              <tr key={v.id}>
                <td>{v.name}</td><td className="tabular-nums">{[v.gstin, v.pan].filter(Boolean).join(", ") || "-"}</td>
                <td>{[v.contactName, v.phone, v.email].filter(Boolean).join(", ") || "-"}</td><td>{v.categories.join(", ") || "-"}</td>
                <td className={v.status === "blacklisted" ? "text-[var(--ct-bad)]" : ""}>{v.status === "active" ? "Active" : v.status === "inactive" ? "Inactive" : "Blacklisted"}{v.statusReason ? <div className="ct-meta">{v.statusReason}</div> : null}</td>
                {canEdit && (
                  <td>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <Btn size={28} onClick={() => setF({ id: v.id, name: v.name, gstin: v.gstin ?? "", pan: v.pan ?? "", contact: v.contactName ?? "", phone: v.phone ?? "", email: v.email ?? "", address: v.address ?? "", categories: v.categories.join(", ") })}>Edit</Btn>
                      {v.status === "active"
                        ? <><Input aria-label={`Reason for ${v.name}`} placeholder="Reason" className="w-36" value={reason[v.id] ?? ""} onChange={(e) => setReason({ ...reason, [v.id]: e.target.value })} />
                          <Btn size={28} disabled={pending} onClick={() => run(() => call("pur_vendor_status", { p_id: v.id, p_status: "blacklisted", p_reason: reason[v.id] ?? "" }), () => router.refresh())}>Blacklist</Btn>
                          <Btn size={28} kind="quiet" disabled={pending} onClick={() => run(() => call("pur_vendor_status", { p_id: v.id, p_status: "inactive", p_reason: reason[v.id] ?? "" }), () => router.refresh())}>Make inactive</Btn></>
                        : <Btn size={28} disabled={pending} onClick={() => run(() => call("pur_vendor_status", { p_id: v.id, p_status: "active" }), () => router.refresh())}>Make active</Btn>}
                    </div>
                  </td>
                )}
              </tr>))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- store: issue, acknowledge, return, reorder
export function IssueForm({ items, departments, staff }: { items: Item[]; departments: { id: number; name: string }[]; staff: { id: number; name: string }[] }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [f, setF] = useState({ item: "", qty: "", deptId: "", deptName: "", toId: "", toName: "", purpose: "" });
  const it = items.find((i) => String(i.id) === f.item);
  return (
    <Card title="Issue from the store">
      <div className="mt-2 grid gap-3 sm:grid-cols-4">
        <Fld label="Item" className="sm:col-span-2"><Select value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })}><option value="">Choose an item</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.stock} {i.unit})</option>)}</Select></Fld>
        <Fld label={`Quantity${it ? ` (${it.unit})` : ""}`}><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Fld>
        <Fld label="Purpose"><Input value={f.purpose} maxLength={200} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Fld>
        <Fld label="Department"><Select value={f.deptId} onChange={(e) => setF({ ...f, deptId: e.target.value })}><option value="">Other (type below)</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld>
        {!f.deptId && <Fld label="Section name"><Input value={f.deptName} maxLength={80} onChange={(e) => setF({ ...f, deptName: e.target.value })} /></Fld>}
        <Fld label="Staff member"><Select value={f.toId} onChange={(e) => setF({ ...f, toId: e.target.value })}><option value="">Someone else (type below)</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
        {!f.toId && <Fld label="Received by (name)"><Input value={f.toName} maxLength={80} onChange={(e) => setF({ ...f, toName: e.target.value })} /></Fld>}
      </div>
      <div className="mt-3"><Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_issue_create", { p: { item_id: f.item || null, qty: f.qty, department_id: f.deptId || null, dept_name: f.deptName, to_staff_id: f.toId || null, to_name: f.toName, purpose: f.purpose } }), () => { setF({ item: "", qty: "", deptId: "", deptName: "", toId: "", toName: "", purpose: "" }); router.refresh(); })}>{pending ? "Saving" : "Issue"}</Btn></div>
      <Say msg={msg} />
    </Card>
  );
}

export function IssueActions({ i, canDesk, mine }: { i: Issue; canDesk: boolean; mine: boolean }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [ret, setRet] = useState({ qty: "", cond: "good", note: "" });
  const out = i.qty - i.returned;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        {i.status === "issued" && (mine || (canDesk && i.toStaffId == null)) && <Btn size={28} disabled={pending} onClick={() => run(() => call("pur_issue_ack", { p_id: i.id }), () => router.refresh())}>{mine ? "Acknowledge receipt" : "Signed for on paper"}</Btn>}
        {canDesk && i.status !== "returned" && (
          <>
            <Input aria-label={`Return quantity for ${i.issueNo}`} placeholder={`Qty (up to ${out})`} className="w-28" inputMode="decimal" value={ret.qty} onChange={(e) => setRet({ ...ret, qty: e.target.value })} />
            <Select aria-label={`Condition of ${i.issueNo}`} value={ret.cond} onChange={(e) => setRet({ ...ret, cond: e.target.value })}><option value="good">Good</option><option value="damaged">Damaged</option></Select>
            {ret.cond === "damaged" && <Input aria-label="What is wrong" placeholder="What is wrong" className="w-40" value={ret.note} onChange={(e) => setRet({ ...ret, note: e.target.value })} />}
            <Btn size={28} disabled={pending} onClick={() => run(() => call("pur_issue_return", { p_id: i.id, p_qty: ret.qty, p_condition: ret.cond, p_note: ret.note }), () => { setRet({ qty: "", cond: "good", note: "" }); router.refresh(); })}>Take back</Btn>
          </>
        )}
      </div>
      <Say msg={msg} />
    </div>
  );
}

export function ReorderPanel({ rows }: { rows: Reorder[] }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [pick, setPick] = useState<number[]>(rows.filter((r) => r.suggested > 0).map((r) => r.itemId));
  if (rows.length === 0) return null;
  return (
    <Card title="Low stock" meta="At or below the reorder level, less what is already on order or in a request.">
      <table className="ct-table mt-2">
        <thead><tr><th /><th>Item</th><th className="text-right">In stock</th><th className="text-right">Level</th><th className="text-right">On order</th><th className="text-right">Suggested</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.itemId}>
            <td><input type="checkbox" aria-label={`Reorder ${r.name}`} disabled={r.suggested <= 0} checked={pick.includes(r.itemId)} onChange={(e) => setPick(e.target.checked ? [...pick, r.itemId] : pick.filter((x) => x !== r.itemId))} /></td>
            <td>{r.name}</td><td className="text-right tabular-nums">{r.stock} {r.unit}</td><td className="text-right tabular-nums">{r.minStock}</td><td className="text-right tabular-nums">{r.onOrder}</td><td className="text-right tabular-nums">{r.suggested}</td>
          </tr>))}
        </tbody>
      </table>
      <div className="mt-3"><Btn kind="primary" disabled={pending || pick.length === 0} onClick={() => run(() => call("pur_reorder_draft", { p_items: pick }), (id) => { if (id) router.push(`/dashboard/purchase/request/${id}`); })}>Make a draft request</Btn></div>
      <Say msg={msg} />
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------- rules
export function RulesPanel({ slabs, rules, canEdit }: { slabs: Slab[]; rules: Rules; canEdit: boolean }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  const [rows, setRows] = useState<{ upTo: string; chain: Level[] }[]>(slabs.length ? slabs.map((s) => ({ upTo: s.upTo == null ? "" : String(s.upTo), chain: s.chain })) : [{ upTo: "", chain: ["head"] }]);
  const [r, setR] = useState({ above: String(rules.quoteAbove), min: String(rules.quoteMin), over: String(rules.overrunPct) });
  const toggle = (i: number, l: Level) => setRows((x) => x.map((row, j) => (j !== i ? row : { ...row, chain: row.chain.includes(l) ? row.chain.filter((c) => c !== l) : [...row.chain, l] })));
  const move = (i: number, l: Level, d: -1 | 1) => setRows((x) => x.map((row, j) => {
    if (j !== i) return row;
    const k = row.chain.indexOf(l); const n = k + d;
    if (k < 0 || n < 0 || n >= row.chain.length) return row;
    const c = [...row.chain]; [c[k], c[n]] = [c[n], c[k]]; return { ...row, chain: c };
  }));
  return (
    <div className="flex flex-col gap-4">
      <Card title="Who approves, by amount" meta="A request goes through its slab's approvers in this order. A step is skipped when nobody holds it.">
        <div className="mt-2 flex flex-col gap-2">
          {rows.map((row, i) => (
            <div key={i} className="rounded-[6px] border border-[var(--ct-line)] p-3">
              <div className="flex flex-wrap items-end gap-3">
                <Fld label={i === rows.length - 1 ? "Any amount above the slabs before" : "Up to (rupees)"}>
                  {i === rows.length - 1 ? <Input disabled value="" placeholder="No limit" /> : <Input inputMode="decimal" disabled={!canEdit} value={row.upTo} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, upTo: e.target.value } : y)))} />}
                </Fld>
                <div className="flex flex-wrap gap-3 pb-1">
                  {LEVELS.map((l) => <label key={l} className="flex items-center gap-1 text-[13px]"><input type="checkbox" disabled={!canEdit} checked={row.chain.includes(l)} onChange={() => toggle(i, l)} />{LEVEL[l]}</label>)}
                </div>
              </div>
              <p className="ct-meta mt-2">Order: {row.chain.length ? row.chain.map((l, k) => <span key={l}>{k > 0 ? ", then " : ""}{LEVEL[l]}{canEdit && row.chain.length > 1 && <> <button type="button" className="ct-more" onClick={() => move(i, l, -1)} aria-label={`Move ${LEVEL[l]} earlier`}>earlier</button> <button type="button" className="ct-more" onClick={() => move(i, l, 1)} aria-label={`Move ${LEVEL[l]} later`}>later</button></>}</span>) : "choose at least one approver"}</p>
              {canEdit && rows.length > 1 && <div className="mt-2"><Btn size={28} kind="quiet" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Remove this slab</Btn></div>}
            </div>
          ))}
          {canEdit && (
            <div className="flex gap-2">
              {rows.length < 8 && <Btn size={28} onClick={() => setRows((x) => [...x.slice(0, -1), { upTo: "", chain: ["head"] }, x[x.length - 1]])}>Add a slab</Btn>}
              <Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_slabs_save", { p: rows.map((row, i) => ({ up_to: i === rows.length - 1 ? null : row.upTo || null, chain: row.chain })) }), () => router.refresh())}>{pending ? "Saving" : "Save the slabs"}</Btn>
            </div>
          )}
          {slabs.length === 0 && <p className="ct-meta">No slabs are set: every request goes to the principal.</p>}
        </div>
      </Card>
      <Card title="Quotation and order rules">
        <div className="mt-2 grid gap-3 sm:grid-cols-4">
          <Fld label="Quotations needed above (rupees)"><Input inputMode="decimal" disabled={!canEdit} value={r.above} onChange={(e) => setR({ ...r, above: e.target.value })} /></Fld>
          <Fld label="How many quotations"><Input inputMode="numeric" disabled={!canEdit} value={r.min} onChange={(e) => setR({ ...r, min: e.target.value })} /></Fld>
          <Fld label="Order may exceed the estimate by (%)"><Input inputMode="decimal" disabled={!canEdit} value={r.over} onChange={(e) => setR({ ...r, over: e.target.value })} /></Fld>
          {canEdit && <div className="flex items-end"><Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_setting_save", { p_quote_above: r.above, p_quote_min: r.min, p_overrun: r.over }), () => router.refresh())}>Save the rules</Btn></div>}
        </div>
      </Card>
      <Say msg={msg} />
    </div>
  );
}
