"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { FactsTable } from "@/ui/kit";
import { PanelButton, useClosePanel } from "@/components/student/record-list";
import { fmtMoney } from "@/components/fees/shared";
import { purchaseCall } from "@/app/dashboard/purchase/actions";
import type { Issue, Item, ReqLine, Request } from "@/lib/data/purchase";
import { AskButton } from "@/components/student/ask-button";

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
      if (r.ok) { setMsg(r.message ? { ok: true, text: r.message } : null); after?.(r.id); } else setMsg({ ok: false, text: r.error ?? "Couldn't save your changes. Please try again." });
    });
  };
  return { msg, setMsg, pending, run };
}
const Say = ({ msg }: { msg: Msg }) => (msg ? <Note ok={msg.ok}>{msg.text}</Note> : null);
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
  const usable = f.purpose.trim() && (f.deptId || f.deptName.trim()) && f.lines.some((l) => (l.itemId || l.description.trim()) && l.qty);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(true); }}>
      <Fld label="Department" htmlFor={`${uid}-d`}><Select id={`${uid}-d`} value={f.deptId} onChange={set("deptId")}><option value="">Not in the list</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld>
      {!f.deptId && <Fld label="Section or department name" htmlFor={`${uid}-dn`}><Input required id={`${uid}-dn`} value={f.deptName} maxLength={80} onChange={set("deptName")} /></Fld>}
      <Fld label="What do you need it for?" htmlFor={`${uid}-p`}><Textarea required id={`${uid}-p`} rows={2} maxLength={500} value={f.purpose} onChange={set("purpose")} /></Fld>
      <Fld label="Needed by" htmlFor={`${uid}-nb`}><Input id={`${uid}-nb`} type="date" value={f.neededBy} onChange={set("neededBy")} /></Fld>
      {f.lines.map((l, i) => (
        <fieldset key={i} className="kc-block flex flex-col gap-4 rounded-[8px] bg-[var(--k-in)] p-4">
          <legend className="sr-only">Item {i + 1}</legend>
          <div className="flex items-center"><b className="mr-auto text-[14px] font-semibold">Item {i + 1}</b>{f.lines.length > 1 && <Btn size={28} kind="danger" icon="trash" onClick={() => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}>Remove</Btn>}</div>
          {items.length > 0 && <Fld label="From the stock list" htmlFor={`${uid}-i${i}`}><Select id={`${uid}-i${i}`} value={l.itemId} onChange={(e) => pick(i, e.target.value)}><option value="">Not in the list</option>{items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Fld>}
          <Fld label="Item" htmlFor={`${uid}-n${i}`}><Input required id={`${uid}-n${i}`} value={l.description} maxLength={120} onChange={(e) => setLine(i, "description", e.target.value)} /></Fld>
          <div className="grid grid-cols-3 gap-3">
            <Fld label="Quantity" htmlFor={`${uid}-q${i}`}><Input required id={`${uid}-q${i}`} inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} /></Fld>
            <Fld label="Unit" htmlFor={`${uid}-u${i}`}><Input id={`${uid}-u${i}`} value={l.unit} maxLength={20} onChange={(e) => setLine(i, "unit", e.target.value)} /></Fld>
            <Fld label="Rate, about" htmlFor={`${uid}-r${i}`}><Input id={`${uid}-r${i}`} inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, "rate", e.target.value)} /></Fld>
          </div>
        </fieldset>
      ))}
      {f.lines.length < 60 && <Btn icon="new" className="self-start" onClick={() => setF((x) => ({ ...x, lines: [...x.lines, blankLine()] }))}>Add an item</Btn>}
      {total > 0 && <FactsTable facts={[["Total, about", money(total)]]} />}
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" kind="primary" disabled={pending || !usable}>{pending ? "Saving…" : "Send for approval"}</Btn>
        <Btn disabled={pending} onClick={() => save(false)}>Keep as a draft</Btn>
      </div>
      <Say msg={msg} />
    </form>
  );
}

export const NewRequest = ({ departments, items }: { departments: { id: number; name: string }[]; items: Item[] }) => (
  <PanelButton label="New request" title="New purchase request" icon="new"><RequestForm init={blankRequest()} departments={departments} items={items} /></PanelButton>
);

// ---- send, change, discard, cancel (the approval itself is in Eternity Operations): the buttons beside the title
export function RequestActions({ r, lines, departments, items }: { r: Request; lines: ReqLine[]; departments: { id: number; name: string }[]; items: Item[] }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  return (
    <>
      <Say msg={msg} />
      {r.status === "draft" && (
        <>
          <AskButton kind="danger" icon="trash" label="Discard" ask="Discard this draft?" disabled={pending} act={() => call("pur_request_cancel", { p_id: r.id })} />
          <PanelButton kind="secondary" icon="edit" label="Edit" title="Edit the request"><EditForm r={r} lines={lines} departments={departments} items={items} /></PanelButton>
          <Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_request_submit", { p_id: r.id }), () => router.refresh())}>Send for approval</Btn>
        </>
      )}
      {(r.status === "pending" || r.status === "approved") && <PanelButton kind="secondary" label="Cancel request" title="Cancel this request"><CancelForm id={r.id} /></PanelButton>}
    </>
  );
}
function EditForm({ r, lines, departments, items }: { r: Request; lines: ReqLine[]; departments: { id: number; name: string }[]; items: Item[] }) {
  const router = useRouter();
  const close = useClosePanel();
  return <RequestForm init={fromRequest(r, lines)} departments={departments} items={items} onDone={() => { close(); router.refresh(); }} />;
}
function CancelForm({ id }: { id: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const { msg, pending, run } = useAct();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => call("pur_request_cancel", { p_id: id, p_reason: note }), () => router.refresh()); }}>
      <Fld label="Reason" htmlFor="pc-why"><Input id="pc-why" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Fld>
      <Btn type="submit" kind="danger" className="self-start" disabled={pending}>Cancel request</Btn>
      <Say msg={msg} />
    </form>
  );
}

// ---- say that I got what was issued to me (the store desk is in Eternity Operations)
export function IssueAck({ i }: { i: Issue }) {
  const router = useRouter();
  const { msg, pending, run } = useAct();
  if (i.status !== "issued") return null;
  return <><Btn kind="primary" disabled={pending} onClick={() => run(() => call("pur_issue_ack", { p_id: i.id }), () => router.refresh())}>I have received it</Btn><Say msg={msg} /></>;
}
