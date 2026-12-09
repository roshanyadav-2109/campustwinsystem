"use client";
import { useState } from "react";
import { ActionForm, Submit } from "@/components/action-form";
import { btnGhost, btnPrimary, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { purCall } from "@/app/(app)/inventory/purchase-actions";

// Client forms of the store and purchase pages. Each one builds the arguments of a 0850 function and posts them to purCall.
const Hidden = ({ fn, go, ok, fields }: { fn: string; go?: string; ok?: string; fields?: Record<string, string | number | null | undefined> }) => (
  <>
    <input type="hidden" name="fn" value={fn} />
    {go && <input type="hidden" name="go" value={go} />}
    {ok && <input type="hidden" name="ok" value={ok} />}
    {Object.entries(fields ?? {}).map(([k, v]) => (v == null ? null : <input key={k} type="hidden" name={k} value={String(v)} />))}
  </>
);

/** A form around one function; the inputs are children named a_<arg> (or o_<key> for the object p). */
export function CallForm({ fn, fields, go, ok, submit, className, children, kind = "ghost", confirm }: {
  fn: string; fields?: Record<string, string | number | null | undefined>; go?: string; ok?: string; submit: string; className?: string; children?: React.ReactNode;
  kind?: "ghost" | "primary" | "quiet"; confirm?: string;
}) {
  return (
    <ActionForm action={purCall} className={className ?? "inline-flex flex-wrap items-end gap-1.5"}>
      <Hidden fn={fn} go={go} ok={ok} fields={fields} />
      {children}
      <span onClickCapture={(e) => { if (confirm && !window.confirm(confirm)) { e.preventDefault(); e.stopPropagation(); } }}>
        <Submit className={kind === "primary" ? btnPrimary : kind === "quiet" ? btnQuiet : btnGhost}>{submit}</Submit>
      </span>
    </ActionForm>
  );
}

type Opt = { id: number; name: string };
type Item = { id: number; store_unit_id: number | null; name: string; unit: string; category: string | null };
type Line = { itemId: string; description: string; unit: string; category: string; qty: string; rate: string };
const blank = (): Line => ({ itemId: "", description: "", unit: "piece", category: "", qty: "", rate: "" });
export type RequestInit = { id?: number; storeId: string; deptId: string; deptName: string; purpose: string; neededBy: string; lines: Line[] };
export const newRequest = (storeId = ""): RequestInit => ({ storeId, deptId: "", deptName: "", purpose: "", neededBy: "", lines: [blank()] });

/** Raise or edit a request. A store request has a store (stock list of that store); a department request has a department or a section name. */
export function RequestForm({ init, stores, departments, items, sectionWord }: { init: RequestInit; stores: Opt[]; departments: Opt[]; items: Item[]; sectionWord: string }) {
  const [f, setF] = useState(init);
  const set = (k: keyof RequestInit) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setLine = (i: number, k: keyof Line, v: string) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));
  const pick = (i: number, id: string) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => {
    if (j !== i) return l;
    const it = items.find((m) => String(m.id) === id);
    return it ? { ...l, itemId: id, description: it.name, unit: it.unit, category: it.category ?? "" } : { ...l, itemId: "" };
  }) }));
  const usable = f.storeId ? items.filter((m) => String(m.store_unit_id) === f.storeId) : items;
  const total = f.lines.reduce((n, l) => n + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const p = {
    id: f.id ?? null, store_unit_id: f.storeId || null, department_id: f.deptId || null, dept_name: f.deptName, purpose: f.purpose, needed_by: f.neededBy || null,
    lines: f.lines.filter((l) => l.itemId || l.description.trim() || l.qty).map((l) => ({ item_id: l.itemId || null, description: l.description, unit: l.unit, category: l.category, qty: l.qty, est_rate: l.rate || 0 })),
  };
  return (
    <ActionForm action={purCall} className="grid gap-3">
      <input type="hidden" name="fn" value="pur_request_save" />
      <input type="hidden" name="j_p" value={JSON.stringify(p)} />
      <input type="hidden" name="go" value="/inventory/requests/{id}" />
      <input type="hidden" name="ok" value="Saved as a draft. Open it to send it for approval." />
      <div className="grid gap-3 sm:grid-cols-3">
        {stores.length > 0 && (
          <div><label className={labelCls} htmlFor="rq-store">For a store</label>
            <select id="rq-store" value={f.storeId} onChange={set("storeId")} className={inputCls}><option value="">Not for a store ({sectionWord})</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        )}
        {!f.storeId && (
          <div><label className={labelCls} htmlFor="rq-dept">{sectionWord}</label>
            <select id="rq-dept" value={f.deptId} onChange={set("deptId")} className={inputCls}><option value="">Other (write it)</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        )}
        {!f.storeId && !f.deptId && <div><label className={labelCls} htmlFor="rq-dn">Name</label><input id="rq-dn" required value={f.deptName} maxLength={80} onChange={set("deptName")} className={inputCls} /></div>}
        <div><label className={labelCls} htmlFor="rq-nb">Needed by</label><input id="rq-nb" type="date" value={f.neededBy} onChange={set("neededBy")} className={inputCls} /></div>
        <div className="sm:col-span-3"><label className={labelCls} htmlFor="rq-why">What it is needed for</label><textarea id="rq-why" required rows={2} maxLength={500} value={f.purpose} onChange={set("purpose")} className={inputCls} /></div>
      </div>
      <div className="grid gap-2">
        {f.lines.map((l, i) => (
          <div key={i} className="grid gap-2 rounded-md border border-cx-line p-3 sm:grid-cols-12">
            <div className="sm:col-span-3"><label className={labelCls}>From the stock list</label>
              <select aria-label={`Item ${i + 1} from the stock list`} value={l.itemId} onChange={(e) => pick(i, e.target.value)} className={inputCls}><option value="">Not in the stock list</option>{usable.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
            <div className="sm:col-span-3"><label className={labelCls}>Item</label><input aria-label={`Item ${i + 1} name`} required={i === 0} value={l.description} maxLength={120} onChange={(e) => setLine(i, "description", e.target.value)} className={inputCls} /></div>
            <div className="sm:col-span-1"><label className={labelCls}>Unit</label><input aria-label={`Item ${i + 1} unit`} value={l.unit} maxLength={20} onChange={(e) => setLine(i, "unit", e.target.value)} className={inputCls} /></div>
            <div className="sm:col-span-1"><label className={labelCls}>Quantity</label><input aria-label={`Item ${i + 1} quantity`} required={i === 0} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls}>Estimated rate</label><input aria-label={`Item ${i + 1} estimated rate`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, "rate", e.target.value)} className={inputCls} /></div>
            <div className="flex items-end sm:col-span-2">{f.lines.length > 1 && <button type="button" className={btnQuiet} onClick={() => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}>Remove</button>}</div>
          </div>
        ))}
        {f.lines.length < 60 && <div><button type="button" className={btnGhost} onClick={() => setF((x) => ({ ...x, lines: [...x.lines, blank()] }))}>Add an item</button></div>}
      </div>
      <p className="text-[13px] text-cx-muted">Estimated total ₹{total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}. The estimate decides who approves it.</p>
      <div><Submit className={btnPrimary}>Save the request</Submit></div>
    </ActionForm>
  );
}

/** A quotation: the vendor's rate for every line of the request. */
export function QuoteForm({ requestId, lines, vendors, init }: {
  requestId: number; lines: { id: number; description: string; qty: number; unit: string }[]; vendors: Opt[];
  init?: { id: number; vendorId: number; gst: string; terms: string; days: string; valid: string; url: string; note: string; rates: Record<number, string> };
}) {
  const [f, setF] = useState(init ?? { id: 0, vendorId: 0, gst: "18", terms: "", days: "", valid: "", url: "", note: "", rates: {} as Record<number, string> });
  const set = (k: "gst" | "terms" | "days" | "valid" | "url" | "note") => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const p = {
    id: f.id || null, request_id: requestId, vendor_id: f.vendorId || null, gst_percent: f.gst || 0, terms: f.terms, delivery_days: f.days || null, valid_until: f.valid || null, doc_url: f.url, note: f.note,
    rates: lines.map((l) => ({ line_id: l.id, rate: f.rates[l.id] || null })),
  };
  return (
    <ActionForm action={purCall} className="grid gap-3">
      <input type="hidden" name="fn" value="pur_quote_save" />
      <input type="hidden" name="j_p" value={JSON.stringify(p)} />
      <input type="hidden" name="ok" value="Quotation saved." />
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2"><label className={labelCls} htmlFor="qt-v">Vendor</label>
          <select id="qt-v" required value={f.vendorId || ""} disabled={!!init} onChange={(e) => setF((x) => ({ ...x, vendorId: Number(e.target.value) }))} className={inputCls}><option value="">Choose</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="qt-g">GST %</label><input id="qt-g" inputMode="decimal" value={f.gst} onChange={set("gst")} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="qt-d">Delivery in days</label><input id="qt-d" inputMode="numeric" value={f.days} onChange={set("days")} className={inputCls} /></div>
      </div>
      <div className="grid gap-2">
        {lines.map((l) => (
          <div key={l.id} className="grid items-end gap-2 sm:grid-cols-12">
            <div className="sm:col-span-8 text-[13.5px] text-cx-text">{l.description} <span className="text-cx-muted">{l.qty} {l.unit}</span></div>
            <div className="sm:col-span-4"><label className={labelCls}>Rate</label><input aria-label={`Rate for ${l.description}`} required inputMode="decimal" value={f.rates[l.id] ?? ""} onChange={(e) => setF((x) => ({ ...x, rates: { ...x.rates, [l.id]: e.target.value } }))} className={inputCls} /></div>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className={labelCls} htmlFor="qt-t">Terms</label><input id="qt-t" maxLength={500} value={f.terms} onChange={set("terms")} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="qt-vu">Valid until</label><input id="qt-vu" type="date" value={f.valid} onChange={set("valid")} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="qt-u">Link to the quotation (https)</label><input id="qt-u" maxLength={500} value={f.url} onChange={set("url")} className={inputCls} /></div>
      </div>
      <div><Submit className={btnPrimary}>Save the quotation</Submit></div>
    </ActionForm>
  );
}

/** Goods receipt: accepted and rejected quantity for each line still due. */
export function GrnForm({ poId, lines }: { poId: number; lines: { id: number; description: string; unit: string; due: number; itemId: number | null }[] }) {
  const [q, setQ] = useState<Record<number, { a: string; r: string; n: string }>>({});
  const set = (id: number, k: "a" | "r" | "n", v: string) => setQ((x) => ({ ...x, [id]: { ...(x[id] ?? { a: "", r: "", n: "" }), [k]: v } }));
  const [challan, setChallan] = useState("");
  const [remarks, setRemarks] = useState("");
  const p = { po_id: poId, challan_no: challan, remarks, lines: lines.filter((l) => q[l.id]?.a || q[l.id]?.r).map((l) => ({ po_line_id: l.id, accepted: q[l.id]?.a || 0, rejected: q[l.id]?.r || 0, remarks: q[l.id]?.n ?? "" })) };
  return (
    <ActionForm action={purCall} className="grid gap-3">
      <input type="hidden" name="fn" value="pur_grn_create" />
      <input type="hidden" name="j_p" value={JSON.stringify(p)} />
      <input type="hidden" name="ok" value="Received into stock." />
      {lines.map((l) => (
        <div key={l.id} className="grid items-end gap-2 sm:grid-cols-12">
          <div className="sm:col-span-5 text-[13.5px] text-cx-text">{l.description} <span className="text-cx-muted">{l.due} {l.unit} still due</span></div>
          <div className="sm:col-span-2"><label className={labelCls}>Accepted</label><input aria-label={`Accepted ${l.description}`} inputMode="decimal" value={q[l.id]?.a ?? ""} onChange={(e) => set(l.id, "a", e.target.value)} className={inputCls} /></div>
          <div className="sm:col-span-2"><label className={labelCls}>Rejected</label><input aria-label={`Rejected ${l.description}`} inputMode="decimal" value={q[l.id]?.r ?? ""} onChange={(e) => set(l.id, "r", e.target.value)} className={inputCls} /></div>
          <div className="sm:col-span-3"><label className={labelCls}>Remark</label><input aria-label={`Remark ${l.description}`} maxLength={300} value={q[l.id]?.n ?? ""} onChange={(e) => set(l.id, "n", e.target.value)} className={inputCls} /></div>
        </div>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor="gr-c">Challan number</label><input id="gr-c" maxLength={60} value={challan} onChange={(e) => setChallan(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="gr-r">Remarks</label><input id="gr-r" maxLength={400} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputCls} /></div>
      </div>
      <p className="text-[12.5px] text-cx-muted">Accepted goods go into the store. A line that is not in the stock list becomes a new item of the request&apos;s store.</p>
      <div><Submit className={btnPrimary}>Record the receipt</Submit></div>
    </ActionForm>
  );
}

/** Approval slabs: for each amount band the approvers, in order. */
export function SlabsForm({ init, levels, titles }: { init: { upTo: string; chain: string[] }[]; levels: string[]; titles: Record<string, string> }) {
  const [rows, setRows] = useState(init.length ? init : [{ upTo: "", chain: [] as string[] }]);
  const upd = (i: number, fn: (r: { upTo: string; chain: string[] }) => { upTo: string; chain: string[] }) => setRows((x) => x.map((r, j) => (j === i ? fn(r) : r)));
  const p = rows.map((r, i) => ({ up_to: i === rows.length - 1 ? null : r.upTo || null, chain: r.chain }));
  return (
    <ActionForm action={purCall} className="grid gap-3">
      <input type="hidden" name="fn" value="pur_slabs_save" />
      <input type="hidden" name="j_p" value={JSON.stringify(p)} />
      <input type="hidden" name="ok" value="Approval rules saved." />
      {rows.map((r, i) => (
        <div key={i} className="rounded-md border border-cx-line p-3">
          <div className="mb-2 flex flex-wrap items-end gap-3">
            {i < rows.length - 1
              ? <div><label className={labelCls}>Up to (₹)</label><input aria-label={`Slab ${i + 1} limit`} required inputMode="decimal" value={r.upTo} onChange={(e) => upd(i, (x) => ({ ...x, upTo: e.target.value }))} className={`${inputCls} !w-36`} /></div>
              : <p className="text-[13.5px] font-medium text-cx-text">Any amount above</p>}
            {rows.length > 1 && <button type="button" className={btnQuiet} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>Remove this band</button>}
          </div>
          <p className="mb-1 text-[12.5px] text-cx-muted">Who approves, in this order (tap to add or take off)</p>
          <div className="flex flex-wrap gap-1.5">
            {levels.map((lv) => {
              const at = r.chain.indexOf(lv);
              return (
                <button key={lv} type="button" aria-pressed={at >= 0}
                  onClick={() => upd(i, (x) => ({ ...x, chain: at >= 0 ? x.chain.filter((c) => c !== lv) : [...x.chain, lv] }))}
                  className={`rounded-md border px-2.5 py-1 text-[13px] ${at >= 0 ? "border-cx-text bg-cx-text text-white" : "border-cx-line-strong bg-cx-card text-cx-text-2 hover:bg-cx-raised"}`}>
                  {at >= 0 ? `${at + 1}. ` : ""}{titles[lv] ?? lv}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {rows.length < 8 && <button type="button" className={btnGhost} onClick={() => setRows((x) => [...x.slice(0, -1), { upTo: "", chain: [] }, x[x.length - 1]])}>Add an amount band</button>}
        <Submit className={btnPrimary}>Save the approval rules</Submit>
      </div>
    </ActionForm>
  );
}
