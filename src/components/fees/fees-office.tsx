"use client";
import { useId, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { Card as OldCard, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/components/console/icons";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import { FeeDialog } from "@/components/fees/fee-dialog";
import { Card, Clear, Fld, Note } from "@/ui/parts";
import {
  cancelInvoice, cancelReceipt, chequeBounced, chequeCleared, decideFeeApproval, lastYearFeeAmounts, moveStudentCredit, payBills, raiseFees, recordPayment, saveFeeHead, saveFeeStructure,
  waiveLateFee, waivePart, withdrawFeeApproval, type PayBillsLine,
} from "@/app/dashboard/fees/actions";
import { FEE_MODES, MODE_LABEL, fmtMoney, fmtDay, round2, todayIST, type FeeApproval, type FeeHead, type FeeMode, type InvoiceView, type PaymentView, type ReceiptData, type StructureRow, type StudentBrief } from "@/components/fees/shared";

type ClassOpt = { id: number; name: string };
type SectionOpt = { id: number; name: string; class_id: number };

const ERR = "text-[13px] text-down";
const OK = "text-[13px] font-medium text-up";

// Fee setup parts (FeeHeadsManager, FeeStructureGrid) are used by Settings only and keep the
// older parts until Settings is redesigned. Everything from "Raise fees" down is the new language.

// ---------------------------------------------------------------------------
// Fee setup: the list of fee heads
// ---------------------------------------------------------------------------
export function FeeHeadsManager({ heads }: { heads: FeeHead[] }) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (input: { id?: number; name: string; isActive: boolean }, after?: () => void) => {
    setError(null);
    start(async () => {
      const res = await saveFeeHead(input);
      if (res.ok) after?.(); else setError(res.error);
    });
  };

  return (
    <OldCard>
      <CardHeader title="Fee heads" />
      <CardBody className="space-y-3">
        {heads.length === 0 && <p className="text-[13px] text-ink-500">No fee heads yet. Add the first one below.</p>}
        <ul>
          {heads.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair py-2">
              {editing?.id === h.id ? (
                <label className="text-[12px] text-ink-700">Name<Input required className="h-8 max-w-56" value={editing.name} maxLength={60} aria-label="Fee head name"
                  onChange={(e) => setEditing({ id: h.id, name: e.target.value })} /></label>
              ) : (
                <span className={`text-[14px] ${h.is_active ? "text-ink-900" : "text-muted line-through"}`}>{h.name}</span>
              )}
              <div className="flex gap-2">
                {editing?.id === h.id ? (
                  <>
                    <Button size="sm" disabled={pending || !editing.name.trim()}
                      onClick={() => run({ id: h.id, name: editing.name, isActive: h.is_active }, () => setEditing(null))}>Save</Button>
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(null)}>Cancel</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing({ id: h.id, name: h.name })}>Rename</Button>
                    <Button size="sm" variant="ghost" disabled={pending}
                      onClick={() => run({ id: h.id, name: h.name, isActive: !h.is_active })}>{h.is_active ? "Switch off" : "Switch on"}</Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="New fee head">
              <Input required value={name} maxLength={60} placeholder="For example, Library" onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <Button disabled={pending || !name.trim()} onClick={() => run({ name, isActive: true }, () => setName(""))}>Add</Button>
        </div>
        {error && <p role="alert" className={ERR}>{error}</p>}
        <p className="hidden text-[12px] text-muted sm:block">A head that is off stays out of new bills. Past bills keep it.</p>
      </CardBody>
    </OldCard>
  );
}

// ---------------------------------------------------------------------------
// Fee setup: amount per class per head
// ---------------------------------------------------------------------------
export function FeeStructureGrid({ classes, heads, structure, yearName }: { classes: ClassOpt[]; heads: FeeHead[]; structure: StructureRow[]; yearName: string }) {
  const saved = useMemo(() => {
    const m: Record<string, string> = {};
    for (const r of structure) m[`${r.class_id}:${r.fee_head_id}`] = String(r.amount);
    return m;
  }, [structure]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const [filled, setFilled] = useState<string | null>(null);
  const valueOf = (k: string) => values[k] ?? saved[k] ?? "";

  // a new year starts empty: put last year's amounts in the boxes, to check and change before saving
  function fillFromLastYear() {
    setError(null); setFilled(null);
    start(async () => {
      const res = await lastYearFeeAmounts();
      if (!res.ok) { setError(res.error); return; }
      const shown = new Set(classes.flatMap((c) => heads.map((h) => `${c.id}:${h.id}`)));
      const next: Record<string, string> = {};
      for (const r of res.rows) {
        const k = `${r.classId}:${r.headId}`;
        if (shown.has(k) && String(r.amount) !== (saved[k] ?? "")) next[k] = String(r.amount);
      }
      setValues((v) => ({ ...v, ...next }));
      const n = Object.keys(next).length;
      setFilled(n ? `${n} ${n === 1 ? "amount" : "amounts"} filled in from ${res.yearName}. Change any that went up, then Save amounts.` : `The amounts already match ${res.yearName}.`);
    });
  }
  const changed = Object.keys(values).filter((k) => (values[k].trim() || "0") !== (saved[k] ?? "0"));
  const rowTotal = (classId: number) => heads.reduce((n, h) => n + (Number(valueOf(`${classId}:${h.id}`)) || 0), 0);

  function save() {
    setError(null); setDone(false);
    const entries: { classId: number; headId: number; amount: number }[] = [];
    for (const k of changed) {
      const [classId, headId] = k.split(":").map(Number);
      const amount = Number(values[k].trim() || "0");
      if (!Number.isFinite(amount) || amount < 0) { setError("Enter each amount as a number, zero or more."); return; }
      entries.push({ classId, headId, amount });
    }
    start(async () => {
      const res = await saveFeeStructure(entries);
      if (res.ok) { setValues({}); setFilled(null); setDone(true); setTimeout(() => setDone(false), 2500); } else setError(res.error);
    });
  }

  return (
    <OldCard>
      <CardHeader eyebrow="Amounts by class" title={yearName}
        action={heads.length > 0 && <Button size="sm" variant="subtle" disabled={pending} onClick={fillFromLastYear}>Fill from last year</Button>} />
      <CardBody>
        {heads.length === 0 ? (
          <p className="text-[13px] text-ink-500">Add a fee head first.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[14px]">
                <thead>
                  <tr>
                    <th className="pb-2 pr-3 text-left text-[12px] font-semibold text-muted">Class</th>
                    {heads.map((h) => (<th key={h.id} className="pb-2 pr-3 text-left text-[12px] font-semibold text-muted">{h.name}</th>))}
                    <th className="pb-2 pl-3 text-right text-[12px] font-semibold text-muted">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((c) => (
                    <tr key={c.id} className="border-t border-hair">
                      <td className="py-1.5 pr-3 font-medium text-ink-900">{c.name}</td>
                      {heads.map((h) => {
                        const k = `${c.id}:${h.id}`;
                        return (
                          <td key={h.id} className="py-1.5 pr-3">
                            <Input className="h-8 w-28 tabular" type="number" min={0} step="0.01" inputMode="decimal" placeholder="0"
                              aria-label={`${h.name} for class ${c.name}`} value={valueOf(k)}
                              onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
                          </td>
                        );
                      })}
                      <td className="py-1.5 pl-3 text-right tabular text-ink-900">{fmtMoney(rowTotal(c.id))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <Button onClick={save} disabled={pending || changed.length === 0}>{pending ? "Saving" : "Save amounts"}</Button>
              {done && <span className={OK}>Saved</span>}
              {error && <span role="alert" className={ERR}>{error}</span>}
            </div>
            {filled && <p role="status" className="mt-2 text-[13px] text-ink-700">{filled}</p>}
          </>
        )}
      </CardBody>
    </OldCard>
  );
}

// ---------------------------------------------------------------------------
// Raise fees (one bill per student, without instalments)
// ---------------------------------------------------------------------------
export function RaiseFeesForm({ classes, sections, classTotals }: { classes: ClassOpt[]; sections: SectionOpt[]; classTotals: Record<number, number> }) {
  const uid = useId();
  const [classId, setClassId] = useState<number | "" | "all">("");
  const [sectionId, setSectionId] = useState<number | "">("");
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);
  const [pending, start] = useTransition();

  // every class that has amounts set: one title and due date raises them all (the same skip rule per class)
  const billable = classes.filter((c) => (classTotals[c.id] ?? 0) > 0);
  const classSections = sections.filter((s) => s.class_id === classId);
  const perStudent = classId === "" || classId === "all" ? 0 : classTotals[classId] ?? 0;

  function submit() {
    if (classId === "") return;
    setError(null); setResult(null);
    start(async () => {
      if (classId === "all") {
        let created = 0, skipped = 0;
        for (const c of billable) {
          const res = await raiseFees({ classId: c.id, sectionId: null, title, dueDate });
          if (!res.ok) {
            // a class with no sections or no students this year has nothing to bill: go on to the next
            if (/no sections|No students are enrolled/.test(res.error)) continue;
            setResult({ created, skipped }); setError(`Class ${c.name}: ${res.error} The classes before it were billed; raising again skips them.`); return;
          }
          created += res.created; skipped += res.skipped;
        }
        setResult({ created, skipped });
        return;
      }
      const res = await raiseFees({ classId, sectionId: sectionId === "" ? null : sectionId, title, dueDate });
      if (res.ok) setResult({ created: res.created, skipped: res.skipped }); else setError(res.error);
    });
  }

  return (
    <Card title="One bill for the year" meta="Without instalments" className="flex flex-col">
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Fld label="Class" htmlFor={`${uid}-c`}>
          <select required id={`${uid}-c`} className="ct-select w-full" value={classId} onChange={(e) => { const v = e.target.value; setClassId(v === "all" ? "all" : v ? Number(v) : ""); setSectionId(""); setResult(null); }}>
            <option value="">Choose a class</option>
            {billable.length > 1 && <option value="all">Every class with amounts ({billable.length})</option>}
            {classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
          </select>
        </Fld>
        <Fld label="Section" htmlFor={`${uid}-s`}>
          <select id={`${uid}-s`} className="ct-select w-full" value={sectionId} disabled={classId === "" || classId === "all"} onChange={(e) => setSectionId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">All sections</option>
            {classSections.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
          </select>
        </Fld>
        <Fld label="Bill name" htmlFor={`${uid}-t`}>
          <input required id={`${uid}-t`} className="ct-input w-full" value={title} maxLength={80} placeholder="Term 1 fees" onChange={(e) => setTitle(e.target.value)} />
        </Fld>
        <Fld label="Due date" htmlFor={`${uid}-d`}>
          <input required id={`${uid}-d`} className="ct-input w-full" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Fld>
      </div>
      <div className="mt-3 min-h-5 text-[13px] text-[var(--ct-text-2)]">
        {classId === "all" && "Each student gets their class amount."}
        {classId !== "" && classId !== "all" && (perStudent > 0
          ? <>Each student: <span className="font-semibold tabular-nums text-[var(--ct-text)]">{fmtMoney(perStudent)}</span></>
          : <span className="ct-needs">No amounts for this class. <Link href="/dashboard/settings/fees" className="ct-link">Set them</Link></span>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="ct-btn ct-btn-primary" onClick={submit} disabled={pending || classId === "" || !title.trim() || !dueDate || (classId !== "all" && perStudent <= 0)}>{pending ? "Making bills" : "Raise fees"}</button>
        {error && <Note ok={false}>{error}</Note>}
      </div>
      {result && (
        <div className="mt-3">
          <Note ok>
            {result.created === 1 ? "1 bill made" : `${result.created} bills made`}
            {result.skipped > 0 && `, ${result.skipped} already had it`}
          </Note>
        </div>
      )}
      <p className="ct-meta mt-auto pt-4">Students who already have a bill with this name are skipped.</p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Collect: the buttons on each bill
// ---------------------------------------------------------------------------
export function InvoiceActions({ invoice, loans = false, student = null }: { invoice: InvoiceView; loans?: boolean; student?: StudentBrief | null }) {
  const [open, setOpen] = useState<"pay" | "refund" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [waiving, setWaiving] = useState<"late" | "part" | null>(null);
  const [reason, setReason] = useState("");
  const [waiveAmt, setWaiveAmt] = useState("");
  const [pending, start] = useTransition();
  if (invoice.status === "cancelled") return null;
  const hasLateFee = invoice.lines.some((l) => l.name === "Late fee" && l.amount > 0);
  const waive = () => {
    setError(null); setInfo(null);
    start(async () => {
      const res = waiving === "part"
        ? await waivePart({ invoiceId: invoice.id, amount: Number(waiveAmt), reason })
        : await waiveLateFee({ invoiceId: invoice.id, reason });
      if (res.ok) {
        setWaiving(null); setReason(""); setWaiveAmt("");
        setInfo(res.pending ? "Sent for approval" : "Waived");
      } else setError(res.error);
    });
  };

  const cancel = () => {
    if (!window.confirm(`Cancel "${invoice.title}"? The student will no longer be asked to pay it.`)) return;
    setError(null);
    start(async () => { const res = await cancelInvoice(invoice.id); if (!res.ok) setError(res.error); });
  };

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap justify-end gap-1">
        {invoice.balance > 0 && <button type="button" className="ct-btn ct-btn-28" onClick={() => setOpen("pay")}>Collect</button>}
        {invoice.paid > 0 && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" onClick={() => setOpen("refund")}>Refund</button>}
        {hasLateFee && invoice.balance > 0 && !waiving && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" onClick={() => setWaiving("late")}>Waive late fee</button>}
        {invoice.balance > 0 && !waiving && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" onClick={() => setWaiving("part")}>Waive part</button>}
        {invoice.paid <= 0 && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={cancel}>Cancel bill</button>}
      </div>
      {waiving && (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {waiving === "part" && (
            <label className="text-[12px] text-ink-700">Amount<input required className="ct-input h-7! w-24 text-[13px]! tabular-nums" type="number" min={0} max={invoice.balance} step="0.01" inputMode="decimal" aria-label="Amount to waive" value={waiveAmt} onChange={(e) => setWaiveAmt(e.target.value)} /></label>
          )}
          <label className="text-[12px] text-ink-700">Reason<input required className="ct-input h-7! w-48 text-[13px]!" aria-label={waiving === "late" ? "Reason for waiving the late fee" : "Reason for the waiver"} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button type="button" className="ct-btn ct-btn-28" disabled={pending || !reason.trim() || (waiving === "part" && !(Number(waiveAmt) > 0))} onClick={waive}>{waiving === "late" ? "Waive late fee" : "Waive"}</button>
          <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => setWaiving(null)}>Back</button>
        </div>
      )}
      {info && <span role="status" className="ct-status ct-ok text-[12px]!">{info}</span>}
      {error && <span role="alert" className="max-w-[320px] text-right text-[12px] text-[var(--ct-bad)]">{error}</span>}
      {open && <PaymentDialog invoice={invoice} refund={open === "refund"} loans={loans} student={student} onClose={() => setOpen(null)} />}
    </div>
  );
}

// The counter's last payment mode (cash, UPI...) is offered first next time, on this browser only.
const MODE_KEY = "ct-fee-mode";
function lastMode(): FeeMode {
  try {
    const m = window.localStorage.getItem(MODE_KEY) as FeeMode | null;
    if (m && FEE_MODES.includes(m) && m !== "loan") return m;
  } catch { /* storage blocked: fall back to cash */ }
  return "cash";
}
function rememberMode(m: FeeMode) {
  try { if (m !== "loan") window.localStorage.setItem(MODE_KEY, m); } catch { /* storage blocked */ }
}

// How the money came: one segmented control (Cash | UPI | Card | Bank), the rarer ways in a second one beside it.
const MAIN_MODES: FeeMode[] = ["cash", "upi", "card", "bank"];
const SHORT_MODE: Partial<Record<FeeMode, string>> = { bank: "Bank", dd: "DD", loan: "Loan" };
function ModePicker({ value, onChange, modes }: { value: FeeMode; onChange: (m: FeeMode) => void; modes: FeeMode[] }) {
  const seg = (list: FeeMode[]) => (
    <span className="ct-seg is-big">
      {list.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} aria-label={MODE_LABEL[m]} title={MODE_LABEL[m]} onClick={() => onChange(m)}>
          {SHORT_MODE[m] ?? MODE_LABEL[m]}
        </button>
      ))}
    </span>
  );
  const main = modes.filter((m) => MAIN_MODES.includes(m));
  const more = modes.filter((m) => !MAIN_MODES.includes(m));
  return (
    <div role="radiogroup" aria-label="How was it paid" className="flex flex-wrap gap-2">
      {main.length > 0 && seg(main)}
      {more.length > 0 && seg(more)}
    </div>
  );
}

// After a payment is saved: a clear "done", the receipt number, and Print receipt as the one main step.
function Saved({ title, receiptNo, lines, made, nextStudent, onClose, waiting }: {
  title: string; receiptNo?: string; lines?: React.ReactNode; made: ReceiptData | null; nextStudent: boolean; onClose: () => void; waiting?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className={`ct-clear${waiting ? "" : " is-check"}`} style={waiting ? { background: "var(--ct-sunk)", color: "var(--ct-muted)" } : undefined}>
          {waiting ? <Icon name="pulse" size={18} /> : <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg>}
        </span>
        <div role="status">
          <div className="text-[16px] font-semibold">{title}</div>
          {receiptNo && <div className="ct-meta mt-0.5">Receipt <span className="ct-code">{receiptNo}</span></div>}
        </div>
      </div>
      {lines}
      {receiptNo && !made && <p className="ct-meta">Print it from Payments below.</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="ct-btn ct-btn-quiet h-10!" onClick={onClose}>Done</button>
        {nextStudent && <Link href="/dashboard/fees?view=collect" className="ct-btn h-10! px-4!">Next student</Link>}
        {made && <ReceiptButton receipt={made} label="Print receipt" big />}
      </div>
    </div>
  );
}

function PaymentDialog({ invoice, refund, loans, student, onClose }: { invoice: InvoiceView; refund: boolean; loans: boolean; student: StudentBrief | null; onClose: () => void }) {
  const uid = useId();
  const limit = refund ? invoice.paid : invoice.balance;
  const [amount, setAmount] = useState(refund ? "" : String(limit));
  const [mode, setMode] = useState<FeeMode>(() => (refund ? "cash" : lastMode()));
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(todayIST());
  const [note, setNote] = useState("");
  const [payee, setPayee] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const value = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(value) && value > 0 && value <= limit && !!paidOn && (mode !== "loan" || !!reference.trim())
    && (!refund || (!!payee.trim() && !!note.trim()));

  function submit() {
    setError(null);
    start(async () => {
      const res = await recordPayment({ invoiceId: invoice.id, amount: value, mode, reference, paidOn, note, isRefund: refund, payee });
      if (res.ok) { setReceipt(res.pending ? "" : res.receiptNo ?? ""); if (!refund) rememberMode(mode); } else setError(res.error);
    });
  }

  // the receipt just made, built from what is on screen, so it can be printed without hunting for it below
  const made: ReceiptData | null = receipt && student ? {
    receiptNo: receipt, paidOn, studentName: student.name, admissionNo: student.admissionNo, classLabel: student.classLabel,
    invoiceTitle: invoice.title, invoiceAmount: invoice.amount, lines: invoice.lines, amount: value, mode,
    reference: reference.trim() || null, note: note.trim() || null, isRefund: refund,
  } : null;
  const modes = FEE_MODES.filter((m) => m !== "loan" || (loans && !refund));
  const needsRef = mode !== "cash";

  return (
    <FeeDialog title={refund ? "Refund" : "Collect fee"} subtitle={[student?.name, invoice.title].filter(Boolean).join(" ")} onClose={onClose}>
      {receipt !== null ? (
        receipt === ""
          ? <Saved waiting title="Sent for approval" made={null} nextStudent={false} onClose={onClose} />
          : <Saved title={refund ? `Refund of ${fmtMoney(value)} saved` : `${fmtMoney(value)} received`} receiptNo={receipt} made={made} nextStudent={!refund} onClose={onClose} />
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (valid && !pending) submit(); }}>
          <div className="flex items-baseline justify-between gap-3 rounded-[8px] bg-[var(--ct-sunk)] px-4 py-3">
            <span className="ct-meta">{refund ? "Paid so far" : "Balance"}</span>
            <span className="ct-fig text-[22px]">{fmtMoney(limit)}</span>
          </div>
          <Fld label={refund ? "Refund amount" : "Amount received"} htmlFor={`${uid}-a`}>
            <input required id={`${uid}-a`} className="ct-input h-11! w-full text-[18px]! font-semibold tabular-nums" type="number" min={0} max={limit} step="0.01" inputMode="decimal" value={amount} autoFocus onChange={(e) => setAmount(e.target.value)} />
          </Fld>
          <div>
            <div className="ct-label mb-1.5">{refund ? "Paid back by" : "Paid by"}</div>
            <ModePicker value={mode} onChange={setMode} modes={modes} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {needsRef && (
              <Fld label={mode === "loan" ? "Lender and loan number" : mode === "upi" ? "UPI reference" : mode === "cheque" || mode === "dd" ? "Cheque or DD number" : "Reference"} htmlFor={`${uid}-r`}
                hint={mode === "loan" ? "For example, SBI 12345678" : undefined}>
                <input required={mode === "loan"} id={`${uid}-r`} className="ct-input w-full" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />
              </Fld>
            )}
            <Fld label="Date" htmlFor={`${uid}-d`}>
              <input required id={`${uid}-d`} className="ct-input w-full" type="date" value={paidOn} max={todayIST()} onChange={(e) => setPaidOn(e.target.value)} />
            </Fld>
            {refund && (
              <Fld label="Paid to" htmlFor={`${uid}-p`} hint="For a minor, the parent">
                <input required id={`${uid}-p`} className="ct-input w-full" value={payee} maxLength={120} onChange={(e) => setPayee(e.target.value)} />
              </Fld>
            )}
            <Fld label={refund ? "Reason" : "Note (optional)"} htmlFor={`${uid}-n`} hint={refund ? "Needs the principal's or finance head's approval" : undefined}>
              <input required={refund} id={`${uid}-n`} className="ct-input w-full" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Fld>
          </div>
          {amount.trim() !== "" && Number.isFinite(value) && value > limit && <span className="ct-needs">At most {fmtMoney(limit)}</span>}
          {error && <Note ok={false}>{error}</Note>}
          <div className="flex gap-2 pt-1">
            <button type="submit" className={`ct-btn ct-btn-primary h-10! px-5! text-[14px]!`} disabled={pending || !valid}>
              {pending ? "Saving" : refund ? "Save refund" : `Save and get receipt`}
            </button>
            <button type="button" className="ct-btn ct-btn-quiet h-10!" onClick={onClose} disabled={pending}>Close</button>
          </div>
        </form>
      )}
    </FeeDialog>
  );
}

// ---------------------------------------------------------------------------
// The Collect card beside a student's dues: amount, how it was paid, one Collect button, then Print receipt in
// the same card. One open bill pays that bill; several open bills take one payment split oldest due first (0801),
// with one combined receipt.
// ---------------------------------------------------------------------------
function splitOldestFirst(bills: InvoiceView[], amount: number): Record<number, string> {
  let left = Math.round(amount * 100);
  const out: Record<number, string> = {};
  for (const b of bills) {
    const take = Math.max(0, Math.min(Math.round(b.balance * 100), left));
    left -= take;
    out[b.id] = take ? String(take / 100) : "";
  }
  return out;
}

type CollectDone = { title: string; receiptNo: string; made: ReceiptData | null; lines?: PayBillsLine[] };

export function CollectCard({ invoices, student, loans = false }: { invoices: InvoiceView[]; student: StudentBrief; loans?: boolean }) {
  const bills = useMemo(() => invoices.filter((i) => i.status !== "cancelled" && i.balance > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id), [invoices]);
  const [done, setDone] = useState<CollectDone | null>(null);
  const [round, setRound] = useState(0);
  if (done) {
    return done.receiptNo === ""
      ? <Saved waiting title="Sent for approval" made={null} nextStudent={false} onClose={() => { setDone(null); setRound((r) => r + 1); }} />
      : <Saved title={done.title} receiptNo={done.receiptNo} made={done.made} nextStudent onClose={() => { setDone(null); setRound((r) => r + 1); }}
          lines={done.lines && (
            <ul className="flex flex-col gap-1.5 text-[14px]">
              {done.lines.map((l) => (
                <li key={l.paymentId} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate">{l.title}</span><span className="ct-code">{l.receiptNo}</span><span className="w-24 text-right tabular-nums">{fmtMoney(l.amount)}</span>
                </li>
              ))}
            </ul>
          )} />;
  }
  if (!bills.length) return <Clear title="Nothing due" />;
  // a bill paid elsewhere on the page (a row's own Collect) starts the form again from the new balances
  const sig = bills.map((b) => `${b.id}:${b.balance}`).join(",");
  return <CollectForm key={`${round}|${sig}`} bills={bills} student={student} loans={loans} onSaved={setDone} />;
}

// The counter's last mode, read once the page is in the browser (the server always draws Cash first).
const noStore = () => () => {};
function CollectForm({ bills, student, loans, onSaved }: { bills: InvoiceView[]; student: StudentBrief; loans: boolean; onSaved: (d: CollectDone) => void }) {
  const uid = useId();
  const one = bills.length === 1;
  const total = round2(bills.reduce((n, b) => n + b.balance, 0));
  const [amount, setAmount] = useState(String(total));
  const [split, setSplit] = useState<Record<number, string>>(() => splitOldestFirst(bills, total));
  const [edited, setEdited] = useState(false);
  const stored = useSyncExternalStore(noStore, lastMode, () => "cash" as FeeMode);
  const [picked, setPicked] = useState<FeeMode | null>(null);
  const mode = picked ?? stored;
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(todayIST());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const value = Number(amount);
  const amountOk = amount.trim() !== "" && Number.isFinite(value) && value > 0 && round2(value) <= total;
  const lineVal = (id: number) => { const v = Number(split[id] || 0); return Number.isFinite(v) ? round2(v) : NaN; };
  const splitSum = round2(bills.reduce((n, b) => n + (lineVal(b.id) || 0), 0));
  const lineBad = bills.some((b) => { const v = lineVal(b.id); return Number.isNaN(v) || v < 0 || v > b.balance; });
  const valid = one
    ? amount.trim() !== "" && Number.isFinite(value) && value > 0 && value <= total && !!paidOn && (mode !== "loan" || !!reference.trim())
    : amountOk && !lineBad && splitSum === round2(value) && !!paidOn && (mode !== "loan" || !!reference.trim());

  function changeAmount(v: string) {
    setAmount(v);
    const n = Number(v);
    if (!one && !edited && Number.isFinite(n) && n > 0) setSplit(splitOldestFirst(bills, Math.min(n, total)));
  }
  function changeLine(id: number, v: string) { setEdited(true); setSplit((s) => ({ ...s, [id]: v })); }
  function resetSplit() { setEdited(false); setSplit(splitOldestFirst(bills, amountOk ? value : 0)); }

  function submit() {
    setError(null);
    start(async () => {
      if (one) {
        const inv = bills[0];
        const res = await recordPayment({ invoiceId: inv.id, amount: value, mode, reference, paidOn, note, isRefund: false, payee: "" });
        if (!res.ok) { setError(res.error); return; }
        rememberMode(mode);
        const receiptNo = res.pending ? "" : res.receiptNo ?? "";
        onSaved({
          title: `${fmtMoney(value)} received`, receiptNo,
          made: receiptNo ? {
            receiptNo, paidOn, studentName: student.name, admissionNo: student.admissionNo, classLabel: student.classLabel,
            invoiceTitle: inv.title, invoiceAmount: inv.amount, lines: inv.lines, amount: value, mode,
            reference: reference.trim() || null, note: note.trim() || null, isRefund: false,
          } : null,
        });
        return;
      }
      const res = await payBills({ studentId: student.id, amount: round2(value), mode, reference, paidOn, note,
        split: bills.map((b) => ({ invoiceId: b.id, amount: lineVal(b.id) || 0 })).filter((l) => l.amount > 0) });
      if (!res.ok) { setError(res.error); return; }
      rememberMode(mode);
      onSaved({
        title: `${fmtMoney(round2(value))} received`, receiptNo: res.receiptNo, lines: res.lines,
        made: {
          receiptNo: res.receiptNo, paidOn, studentName: student.name, admissionNo: student.admissionNo, classLabel: student.classLabel,
          invoiceTitle: "Fees", invoiceAmount: round2(value), lines: [], amount: round2(value), mode,
          reference: reference.trim() || null, note: note.trim() || null, isRefund: false,
          combined: { receiptNo: res.receiptNo, bills: res.lines.map((l) => ({ receiptNo: l.receiptNo, title: l.title, amount: l.amount })) },
        },
      });
    });
  }

  const needsRef = mode !== "cash";
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (valid && !pending) submit(); }}>
      <Fld label="Amount" htmlFor={`${uid}-a`}>
        <input required id={`${uid}-a`} className="ct-input h-11! w-full text-[20px]! font-semibold tabular-nums" type="number" min={0} max={total} step="0.01" inputMode="decimal"
          value={amount} autoFocus onChange={(e) => changeAmount(e.target.value)} />
      </Fld>
      {one && amount.trim() !== "" && Number.isFinite(value) && value > total && <span className="ct-needs -mt-2">At most {fmtMoney(total)}</span>}
      <div>
        <div className="ct-label mb-1.5">Paid by</div>
        <ModePicker value={mode} onChange={setPicked} modes={FEE_MODES.filter((m) => m !== "loan" || loans)} />
      </div>
      {needsRef && (
        <Fld label={mode === "loan" ? "Lender and loan number" : mode === "upi" ? "UPI reference" : mode === "cheque" || mode === "dd" ? "Cheque or DD number" : "Reference"} htmlFor={`${uid}-r`}
          hint={mode === "loan" ? "For example, SBI 12345678" : undefined}>
          <input required={mode === "loan"} id={`${uid}-r`} className="ct-input w-full" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />
        </Fld>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Date" htmlFor={`${uid}-d`}>
          <input required id={`${uid}-d`} className="ct-input w-full" type="date" value={paidOn} max={todayIST()} onChange={(e) => setPaidOn(e.target.value)} />
        </Fld>
        <Fld label="Note" htmlFor={`${uid}-n`}>
          <input id={`${uid}-n`} className="ct-input w-full" value={note} maxLength={300} placeholder="Optional" onChange={(e) => setNote(e.target.value)} />
        </Fld>
      </div>
      {!one && (
        <div>
          <div className="mb-1.5 flex items-center gap-2">
            <span className="ct-label">Oldest bill first</span>
            {edited && <button type="button" className="ct-more" onClick={resetSplit}>Reset</button>}
          </div>
          <ul className="flex flex-col gap-1.5">
            {bills.map((b) => {
              const v = lineVal(b.id);
              const bad = Number.isNaN(v) || v < 0 || v > b.balance;
              return (
                <li key={b.id} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px]">{b.title}</span>
                    <span className="ct-meta block tabular-nums">{fmtMoney(b.balance)} by {fmtDay(b.dueDate)}</span>
                  </span>
                  <input className={`ct-input h-8! w-28 text-right tabular-nums ${bad ? "border-[var(--ct-bad)]!" : ""}`} type="number" min={0} max={b.balance} step="0.01" inputMode="decimal"
                    aria-label={`Pay now on ${b.title}`} value={split[b.id] ?? ""} onChange={(e) => changeLine(b.id, e.target.value)} />
                </li>
              );
            })}
          </ul>
          {amountOk && splitSum !== round2(value) && <p className="ct-needs mt-2">Split is {fmtMoney(splitSum)}, received {fmtMoney(round2(value))}</p>}
        </div>
      )}
      {error && <Note ok={false}>{error}</Note>}
      <div className="flex justify-end">
        <button type="submit" className="ct-btn ct-btn-primary h-10! px-5!" disabled={pending || !valid}>
          {pending ? "Saving" : valid ? `Collect ${fmtMoney(round2(value))}` : "Collect"}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// A receipt's own steps: cancel it, or mark a cheque or DD cleared or bounced
// ---------------------------------------------------------------------------
export function ReceiptActions({ payment }: { payment: PaymentView }) {
  const [mode, setMode] = useState<"cancel" | "bounce" | null>(null);
  const [reason, setReason] = useState("");
  const [charge, setCharge] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (payment.kind !== "payment" || payment.status !== "valid" || payment.mode === "credit") return null;
  const cheque = (payment.mode === "cheque" || payment.mode === "dd") && payment.chequeStatus === "received";
  const run = (fn: () => Promise<{ ok: true; pending?: boolean } | { ok: false; error: string }>) => {
    setMsg(null);
    start(async () => {
      const res = await fn();
      if (res.ok) { setMode(null); setReason(""); setCharge(""); if (res.pending) setMsg({ ok: true, text: "Sent for approval" }); }
      else setMsg({ ok: false, text: res.error });
    });
  };
  return (
    <div className="flex flex-col items-end gap-1">
      {!mode && (
        <div className="flex flex-wrap justify-end gap-1">
          {cheque && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => run(() => chequeCleared(payment.id))}>Cleared</button>}
          {cheque && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => setMode("bounce")}>Bounced</button>}
          {payment.mode !== "online" && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => setMode("cancel")}>Cancel receipt</button>}
        </div>
      )}
      {mode && (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <label className="text-[12px] text-ink-700">Reason<input required className="ct-input h-7! w-48 text-[13px]!" aria-label={mode === "bounce" ? "Reason the bank gave" : "Why the receipt is cancelled"} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {mode === "bounce" && (
            <input className="ct-input h-7! w-24 text-[13px]! tabular-nums" type="number" min={0} step="0.01" inputMode="decimal" aria-label="Bounce charge (optional)" placeholder="Charge"
              value={charge} onChange={(e) => setCharge(e.target.value)} />
          )}
          <button type="button" className="ct-btn ct-btn-28" disabled={pending || !reason.trim()}
            onClick={() => run(() => mode === "bounce"
              ? chequeBounced({ paymentId: payment.id, reason, charge: Number(charge) || 0 })
              : cancelReceipt({ paymentId: payment.id, reason }))}>{mode === "bounce" ? "Save bounce" : "Cancel receipt"}</button>
          <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => setMode(null)}>Back</button>
        </div>
      )}
      {msg && (msg.ok
        ? <span role="status" className="ct-status ct-ok text-[12px]!">{msg.text}</span>
        : <span role="alert" className="max-w-[280px] text-right text-[12px] text-[var(--ct-bad)]">{msg.text}</span>)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Student credit (money paid beyond what the bills now ask)
// ---------------------------------------------------------------------------
export function StudentCredit({ studentId, credit, hasOpen }: { studentId: number; credit: number; hasOpen: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (credit <= 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[8px] bg-[var(--ct-sunk)] px-4 py-2.5">
      <span className="ct-meta">Credit</span>
      <span className="ct-fig text-[18px]">{fmtMoney(credit)}</span>
      <span className="ct-meta">{hasOpen ? "Can pay the open bills" : "Refund it from the bill that holds it"}</span>
      <span className="ml-auto flex items-center gap-2">
        {hasOpen && (
          <button type="button" className="ct-btn ct-btn-28" disabled={pending} onClick={() => start(async () => {
            const res = await moveStudentCredit(studentId);
            setMsg(res.ok ? { ok: true, text: "Used on the open bills" } : { ok: false, text: res.error });
          })}>Use on open bills</button>
        )}
        {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Requests waiting for approval (refunds, cancellations, waivers, concessions)
// ---------------------------------------------------------------------------
export function FeeApprovals({ items, myUid, canDecide }: { items: FeeApproval[]; myUid: string; canDecide: boolean }) {
  const [note, setNote] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!items.length) return null;
  const act = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setError(null);
    start(async () => { const res = await fn(); if (!res.ok) setError(res.error); });
  };
  return (
    <Card title="Waiting for approval">
      <ul className="-my-1 flex flex-col gap-1">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-[14px]">{a.summary}</div>
              <div className="ct-meta">{a.reason} {fmtDay(a.createdAt.slice(0, 10))}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {canDecide && a.makerUid !== myUid && (
                <>
                  <input className="ct-input h-7! w-44 text-[13px]!" aria-label="Note (needed to turn down)" placeholder="Note (to turn down)" maxLength={300}
                    value={note[a.id] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [a.id]: e.target.value }))} />
                  <button type="button" className={`ct-btn ct-btn-28 ct-btn-primary`} disabled={pending} onClick={() => act(() => decideFeeApproval({ id: a.id, approve: true, note: note[a.id] }))}>Approve</button>
                  <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending || !(note[a.id] ?? "").trim()}
                    onClick={() => act(() => decideFeeApproval({ id: a.id, approve: false, note: note[a.id] }))}>Turn down</button>
                </>
              )}
              {a.makerUid === myUid && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => act(() => withdrawFeeApproval(a.id))}>Withdraw</button>}
            </div>
          </li>
        ))}
      </ul>
      {error && <Note ok={false}>{error}</Note>}
    </Card>
  );
}
