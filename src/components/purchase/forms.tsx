"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Card, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { purchaseCall } from "@/app/dashboard/purchase/actions";
import type { Issue, Item, ReqLine, Request } from "@/lib/data/purchase";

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
        {!f.deptId && <Fld label="Section or department name" htmlFor={`${uid}-dn`}><Input required id={`${uid}-dn`} value={f.deptName} maxLength={80} onChange={set("deptName")} /></Fld>}
        <Fld label="Needed by" htmlFor={`${uid}-nb`}><Input id={`${uid}-nb`} type="date" value={f.neededBy} onChange={set("neededBy")} /></Fld>
        <Fld label="What it is needed for" htmlFor={`${uid}-p`} className="sm:col-span-3"><Textarea required id={`${uid}-p`} rows={2} maxLength={500} value={f.purpose} onChange={set("purpose")} /></Fld>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {f.lines.map((l, i) => (
          <div key={i} className="grid gap-2 rounded-[6px] border border-[var(--ct-line)] p-3 sm:grid-cols-12">
            <Fld label="From the stock list" className="sm:col-span-3">
              <Select aria-label={`Item ${i + 1} from the stock list`} value={l.itemId} onChange={(e) => pick(i, e.target.value)}><option value="">Not in stock list</option>{items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
            </Fld>
            <Fld label="Item" className="sm:col-span-3"><Input required aria-label={`Item ${i + 1} name`} value={l.description} maxLength={120} onChange={(e) => setLine(i, "description", e.target.value)} /></Fld>
            <Fld label="Unit" className="sm:col-span-1"><Input aria-label={`Item ${i + 1} unit`} value={l.unit} maxLength={20} onChange={(e) => setLine(i, "unit", e.target.value)} /></Fld>
            <Fld label="Quantity" className="sm:col-span-1"><Input required aria-label={`Item ${i + 1} quantity`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} /></Fld>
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

// ---- send, discard, cancel (the approval itself is in Eternity Operations)
export function RequestActions({ r, mine }: { r: Request; mine: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const { msg, pending, run } = useAct();
  return (
    <div className="flex flex-col gap-3">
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

// ---- acknowledge what was issued to me (the store desk is in Eternity Operations)
export function IssueAck({ i }: { i: Issue }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  if (i.status !== "issued") return null;
  return (
    <div className="flex flex-col gap-1">
      <Btn size={28} disabled={pending} onClick={() => run(() => call("pur_issue_ack", { p_id: i.id }), () => router.refresh())}>Acknowledge receipt</Btn>
      <Say msg={msg} />
    </div>
  );
}
