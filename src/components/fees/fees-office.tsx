"use client";
import { useId, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import Link from "@/components/ui/hover-link";
import { ReceiptButton } from "@/components/fees/fees-downloads";
import { Btn, Clear, Fld, Input, Note, Select } from "@/ui/parts";
import { Choices, Icon, Sign, StateButton } from "@/ui/kit";
import {
  cancelInvoice, cancelReceipt, chequeBounced, chequeCleared, decideFeeApproval, moveStudentCredit, payBills, raiseFees, recordPayment,
  waiveLateFee, waivePart, withdrawFeeApproval, type PayBillsLine,
} from "@/app/dashboard/fees/actions";
import { FEE_MODES, MODE_LABEL, fmtMoney, fmtDay, round2, todayIST, type FeeApproval, type FeeMode, type InvoiceView, type PaymentView, type ReceiptData, type StudentBrief } from "@/components/fees/shared";
import { AskButton } from "@/components/student/ask-button";
import { Facts, Records } from "@/components/student/record-list";

type ClassOpt = { id: number; name: string };
type SectionOpt = { id: number; name: string; class_id: number };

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
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Fld label="Class" htmlFor={`${uid}-c`}>
        <Select required id={`${uid}-c`} value={classId} onChange={(e) => { const v = e.target.value; setClassId(v === "all" ? "all" : v ? Number(v) : ""); setSectionId(""); setResult(null); }}>
          <option value="">Choose a class</option>
          {billable.length > 1 && <option value="all">Every class with amounts ({billable.length})</option>}
          {classes.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
        </Select>
      </Fld>
      {classId !== "" && classId !== "all" && (
        <Fld label="Section" htmlFor={`${uid}-s`}>
          <Select id={`${uid}-s`} value={sectionId} onChange={(e) => setSectionId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">All sections</option>
            {classSections.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
          </Select>
        </Fld>
      )}
      <Fld label="Bill name" htmlFor={`${uid}-t`} hint="Students who already have a bill with this name are skipped.">
        <Input required id={`${uid}-t`} value={title} maxLength={80} placeholder="Term 1 fees" onChange={(e) => setTitle(e.target.value)} />
      </Fld>
      <Fld label="Due date" htmlFor={`${uid}-d`}><Input required id={`${uid}-d`} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Fld>
      {classId === "all" && <p>Each student gets their class amount.</p>}
      {classId !== "" && classId !== "all" && (perStudent > 0
        ? <p>Each student pays <b className="tabular-nums">{fmtMoney(perStudent)}</b></p>
        : <p className="kc-warn"><Icon name="warning-circle" size={18} /><span>No amounts for this class. <Link href="/dashboard/settings/fees" className="underline underline-offset-[3px]">Set them</Link></span></p>)}
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Raise fees" working="Making bills" done="Raised" disabled={classId === "" || !title.trim() || !dueDate || (classId !== "all" && perStudent <= 0)} />
      {error && <Note ok={false}>{error}</Note>}
      {result && <Note ok>{result.created === 1 ? "1 bill made" : `${result.created} bills made`}{result.skipped > 0 && `, ${result.skipped} already had it`}</Note>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Collect: the steps on one bill, in its side panel. A payment or a refund is filled in there too.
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

  if (open) return (
    <section>
      <h3 className="t-h2 mb-4">{open === "refund" ? "Refund" : "Collect fee"}</h3>
      <PaymentForm key={open} invoice={invoice} refund={open === "refund"} loans={loans} student={student} onClose={() => setOpen(null)} />
    </section>
  );
  return (
    <div className="space-y-5">
      {!waiving && (
        <div className="flex flex-wrap gap-2">
          {invoice.balance > 0 && <Btn kind="primary" onClick={() => setOpen("pay")}>Collect</Btn>}
          {invoice.paid > 0 && <Btn onClick={() => setOpen("refund")}>Refund</Btn>}
          {hasLateFee && invoice.balance > 0 && <Btn onClick={() => setWaiving("late")}>Waive late fee</Btn>}
          {invoice.balance > 0 && <Btn onClick={() => setWaiving("part")}>Waive part</Btn>}
          {invoice.paid <= 0 && <AskButton label="Cancel bill" name={`Cancel ${invoice.title}`} ask={`Cancel "${invoice.title}"?`} disabled={pending} act={() => cancelInvoice(invoice.id)}>The student will no longer be asked to pay it.</AskButton>}
        </div>
      )}
      {waiving && (
        <div className="space-y-5">
          <h3 className="t-h2">{waiving === "late" ? "Waive late fee" : "Waive part"}</h3>
          {waiving === "part" && <Fld label="Amount to waive" htmlFor={`w-a-${invoice.id}`} hint={`At most ${fmtMoney(invoice.balance)}`}><Input required id={`w-a-${invoice.id}`} className="tabular-nums" type="number" min={0} max={invoice.balance} step="0.01" inputMode="decimal" value={waiveAmt} onChange={(e) => setWaiveAmt(e.target.value)} /></Fld>}
          <Fld label={waiving === "late" ? "Reason for waiving the late fee" : "Reason for the waiver"} htmlFor={`w-r-${invoice.id}`}><Input required id={`w-r-${invoice.id}`} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          <div className="flex flex-wrap gap-2">
            <Btn kind="primary" disabled={pending || !reason.trim() || (waiving === "part" && !(Number(waiveAmt) > 0))} onClick={waive}>{waiving === "late" ? "Waive late fee" : "Waive"}</Btn>
            <Btn kind="quiet" disabled={pending} onClick={() => setWaiving(null)}>Back</Btn>
          </div>
        </div>
      )}
      {info && <Note ok>{info}</Note>}
      {error && <Note ok={false}>{error}</Note>}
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

// How the money came, every way in view.
const SHORT_MODE: Partial<Record<FeeMode, string>> = { bank: "Bank", dd: "DD", loan: "Loan" };
function ModePicker({ value, onChange, modes }: { value: FeeMode; onChange: (m: FeeMode) => void; modes: FeeMode[] }) {
  return <Choices label="How was it paid" value={value} options={modes.map((m) => ({ value: m, label: SHORT_MODE[m] ?? MODE_LABEL[m] }))} onChange={([m]) => { if (m) onChange(m as FeeMode); }} />;
}

// After a payment is saved: a clear "done", the receipt number, and Print receipt as the one main step.
function Saved({ title, receiptNo, lines, made, nextStudent, onClose, waiting }: {
  title: string; receiptNo?: string; lines?: React.ReactNode; made: ReceiptData | null; nextStudent: boolean; onClose: () => void; waiting?: boolean;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3" role="status">
        {waiting ? <Icon name="clock" size={24} /> : <Sign kind="ok" size={24} />}
        <div>
          <div className="text-[16px] font-semibold">{title}</div>
          {receiptNo && <div className="mt-0.5">Receipt {receiptNo}</div>}
        </div>
      </div>
      {lines}
      {receiptNo && !made && <p>Print it from Payments below.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {made && <ReceiptButton receipt={made} label="Print receipt" big />}
        {nextStudent && <Btn href="/dashboard/fees?view=collect">Next student</Btn>}
        <Btn kind="quiet" onClick={onClose}>Done</Btn>
      </div>
    </div>
  );
}

function PaymentForm({ invoice, refund, loans, student, onClose }: { invoice: InvoiceView; refund: boolean; loans: boolean; student: StudentBrief | null; onClose: () => void }) {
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

  if (receipt === "") return <Saved waiting title="Sent for approval" made={null} nextStudent={false} onClose={onClose} />;
  if (receipt !== null) return <Saved title={refund ? `Refund of ${fmtMoney(value)} saved` : `${fmtMoney(value)} received`} receiptNo={receipt} made={made} nextStudent={!refund} onClose={onClose} />;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (valid && !pending) submit(); }}>
      <Fld label={refund ? "Refund amount" : "Amount received"} htmlFor={`${uid}-a`} hint={refund ? `Paid so far ${fmtMoney(limit)}` : `Balance ${fmtMoney(limit)}`}
        error={amount.trim() !== "" && Number.isFinite(value) && value > limit ? `At most ${fmtMoney(limit)}` : null}>
        <Input required id={`${uid}-a`} className="text-[18px]! font-semibold tabular-nums" type="number" min={0} max={limit} step="0.01" inputMode="decimal" value={amount} autoFocus onChange={(e) => setAmount(e.target.value)} />
      </Fld>
      <div>
        <div className="ct-label mb-1.5">{refund ? "Paid back by" : "Paid by"}</div>
        <ModePicker value={mode} onChange={setMode} modes={modes} />
      </div>
      {needsRef && <Reference uid={uid} mode={mode} value={reference} onChange={setReference} />}
      <Fld label="Date" htmlFor={`${uid}-d`}><Input required id={`${uid}-d`} type="date" value={paidOn} max={todayIST()} onChange={(e) => setPaidOn(e.target.value)} /></Fld>
      {refund && <Fld label="Paid to" htmlFor={`${uid}-p`} hint="For a minor, the parent"><Input required id={`${uid}-p`} value={payee} maxLength={120} onChange={(e) => setPayee(e.target.value)} /></Fld>}
      <Fld label={refund ? "Reason" : "Note"} htmlFor={`${uid}-n`} hint={refund ? "Needs the principal's or finance head's approval" : "Optional"}><Input required={refund} id={`${uid}-n`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Fld>
      {error && <Note ok={false}>{error}</Note>}
      <div className="flex flex-wrap gap-2">
        <StateButton type="submit" state={pending ? "working" : "ready"} ready={refund ? "Save refund" : "Save and get receipt"} working="Saving" done="Saved" disabled={!valid} />
        <Btn kind="quiet" onClick={onClose} disabled={pending}>Back</Btn>
      </div>
    </form>
  );
}

// The number that goes with a way of paying other than cash.
function Reference({ uid, mode, value, onChange }: { uid: string; mode: FeeMode; value: string; onChange: (v: string) => void }) {
  return (
    <Fld label={mode === "loan" ? "Lender and loan number" : mode === "upi" ? "UPI reference" : mode === "cheque" || mode === "dd" ? "Cheque or DD number" : "Reference"} htmlFor={`${uid}-r`}
      hint={mode === "loan" ? "For example, SBI 12345678" : undefined}>
      <Input required={mode === "loan"} id={`${uid}-r`} value={value} maxLength={80} onChange={(e) => onChange(e.target.value)} />
    </Fld>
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
            <ul className="space-y-2 text-[14px]">
              {done.lines.map((l) => (
                <li key={l.paymentId} className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">{l.title}<span className="block text-[13px]">{l.receiptNo}</span></span><b className="tabular-nums">{fmtMoney(l.amount)}</b>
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
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (valid && !pending) submit(); }}>
      <Fld label="Amount" htmlFor={`${uid}-a`} error={one && amount.trim() !== "" && Number.isFinite(value) && value > total ? `At most ${fmtMoney(total)}` : null}>
        <Input required id={`${uid}-a`} className="text-[20px]! font-semibold tabular-nums" type="number" min={0} max={total} step="0.01" inputMode="decimal"
          value={amount} autoFocus onChange={(e) => changeAmount(e.target.value)} />
      </Fld>
      <div>
        <div className="ct-label mb-1.5">Paid by</div>
        <ModePicker value={mode} onChange={setPicked} modes={FEE_MODES.filter((m) => m !== "loan" || loans)} />
      </div>
      {needsRef && <Reference uid={uid} mode={mode} value={reference} onChange={setReference} />}
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Date" htmlFor={`${uid}-d`}><Input required id={`${uid}-d`} type="date" value={paidOn} max={todayIST()} onChange={(e) => setPaidOn(e.target.value)} /></Fld>
        <Fld label="Note" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={note} maxLength={300} placeholder="Optional" onChange={(e) => setNote(e.target.value)} /></Fld>
      </div>
      {!one && (
        <div>
          <div className="mb-2 flex min-h-7 items-center gap-2">
            <span className="ct-label mr-auto">Oldest bill first</span>
            {edited && <Btn size={28} kind="quiet" onClick={resetSplit}>Reset</Btn>}
          </div>
          <ul className="space-y-2">
            {bills.map((b) => {
              const v = lineVal(b.id);
              const bad = Number.isNaN(v) || v < 0 || v > b.balance;
              return (
                <li key={b.id} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px]" title={b.title}>{b.title}</span>
                    <span className="block text-[13px] tabular-nums">{fmtMoney(b.balance)} by {fmtDay(b.dueDate)}</span>
                  </span>
                  <Input className="w-28! text-right tabular-nums" aria-invalid={bad || undefined} type="number" min={0} max={b.balance} step="0.01" inputMode="decimal"
                    aria-label={`Pay now on ${b.title}`} value={split[b.id] ?? ""} onChange={(e) => changeLine(b.id, e.target.value)} />
                </li>
              );
            })}
          </ul>
          {amountOk && splitSum !== round2(value) && <p className="kc-warn mt-3"><Icon name="warning-circle" size={18} />Split is {fmtMoney(splitSum)}, received {fmtMoney(round2(value))}</p>}
        </div>
      )}
      {error && <Note ok={false}>{error}</Note>}
      <StateButton type="submit" className="w-full" state={pending ? "working" : "ready"} ready={valid ? `Collect ${fmtMoney(round2(value))}` : "Collect"} working="Saving" done="Saved" disabled={!valid} />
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
    <div className="space-y-5">
      {!mode && (
        <div className="flex flex-wrap gap-2">
          {cheque && <Btn disabled={pending} onClick={() => run(() => chequeCleared(payment.id))}>Cleared</Btn>}
          {cheque && <Btn disabled={pending} onClick={() => setMode("bounce")}>Bounced</Btn>}
          {payment.mode !== "online" && <Btn disabled={pending} onClick={() => setMode("cancel")}>Cancel receipt</Btn>}
        </div>
      )}
      {mode && (
        <div className="space-y-5">
          <h3 className="t-h2">{mode === "bounce" ? "The cheque bounced" : "Cancel receipt"}</h3>
          <Fld label={mode === "bounce" ? "Reason the bank gave" : "Why the receipt is cancelled"} htmlFor={`rc-${payment.id}`}><Input required id={`rc-${payment.id}`} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          {mode === "bounce" && <Fld label="Bounce charge" htmlFor={`rb-${payment.id}`} hint="Optional"><Input id={`rb-${payment.id}`} className="tabular-nums" type="number" min={0} step="0.01" inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value)} /></Fld>}
          <div className="flex flex-wrap gap-2">
            <Btn kind="primary" disabled={pending || !reason.trim()}
              onClick={() => run(() => mode === "bounce"
                ? chequeBounced({ paymentId: payment.id, reason, charge: Number(charge) || 0 })
                : cancelReceipt({ paymentId: payment.id, reason }))}>{mode === "bounce" ? "Save bounce" : "Cancel receipt"}</Btn>
            <Btn kind="quiet" disabled={pending} onClick={() => setMode(null)}>Back</Btn>
          </div>
        </div>
      )}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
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
    <div className="mb-6 flex w-fit max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-[8px] bg-panel px-[18px] py-3">
      <span><b className="tabular-nums">{fmtMoney(credit)}</b> credit. {hasOpen ? "It can pay the open bills." : "Refund it from the bill that holds it."}</span>
      {hasOpen && (
        <Btn size={28} className="bg-white!" disabled={pending} onClick={() => start(async () => {
          const res = await moveStudentCredit(studentId);
          setMsg(res.ok ? { ok: true, text: "Used on the open bills" } : { ok: false, text: res.error });
        })}>Use on open bills</Btn>
      )}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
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
    <div className="mb-9">
      <Records label="Waiting for approval" title="Waiting for approval" size={10} onOpen={() => setError(null)}
        columns={[{ label: "Request", width: "44%" }, { label: "Reason" }, { label: "Amount", width: "130px", align: "right", wide: true }, { label: "Asked on", width: "140px" }]}
        rows={items.map((a) => {
          const mine = a.makerUid === myUid, decide = canDecide && !mine;
          return {
            id: a.id, name: a.summary, cells: [a.summary, a.reason, a.amount == null ? "" : fmtMoney(a.amount), fmtDay(a.createdAt.slice(0, 10))],
            body: (
              <>
                <Facts facts={[["Reason", a.reason], ["Amount", a.amount == null ? null : fmtMoney(a.amount)], ["Asked on", fmtDay(a.createdAt.slice(0, 10))]]} />
                {decide && <Fld label="Note" htmlFor={`fa-${a.id}`} hint="Needed to turn it down"><Input id={`fa-${a.id}`} maxLength={300} value={note[a.id] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [a.id]: e.target.value }))} /></Fld>}
                {error && <Note ok={false}>{error}</Note>}
              </>
            ),
            foot: decide ? (
              <div className="flex flex-wrap gap-2">
                <Btn kind="primary" disabled={pending} onClick={() => act(() => decideFeeApproval({ id: a.id, approve: true, note: note[a.id] }))}>Approve</Btn>
                <Btn disabled={pending || !(note[a.id] ?? "").trim()} onClick={() => act(() => decideFeeApproval({ id: a.id, approve: false, note: note[a.id] }))}>Turn down</Btn>
              </div>
            ) : mine ? <Btn disabled={pending} onClick={() => act(() => withdrawFeeApproval(a.id))}>Withdraw</Btn> : undefined,
          };
        })} />
    </div>
  );
}
