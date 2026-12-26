"use client";
// The form a student or parent fills to send proof of a payment made outside the app (bank transfer, UPI, cheque, cash
// deposit). It opens in the Fees page's side panel.
import { useState } from "react";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, Icon, StateButton } from "@/ui/kit";
import { sendProof, signProofUpload } from "@/app/dashboard/fees/proof-actions";
import type { InvoiceView } from "@/components/fees/shared";
import { day, money, type useAct } from "./records";

export const PROOF_METHOD: Record<string, string> = { bank: "Bank transfer", upi: "UPI", cheque: "Cheque", cash_deposit: "Cash deposited in bank" };
export type FeeProof = {
  id: number; amount: number; paid_on: string; method: string; reference: string; status: "waiting" | "approved" | "refused";
  reason: string | null; receipt_no: string | null; submitted_at: string; bills: number[]; titles: string[];
};
export type Part = { date: string; amount: number; paid: number };

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export function ProofForm({ studentId, dues, act, onSent }: { studentId: number; dues: InvoiceView[]; act: ReturnType<typeof useAct>; onSent: () => void }) {
  // one token for this form: pressing Send twice still makes one proof
  const [token] = useState(() => crypto.randomUUID());
  const [picked, setPicked] = useState<number[]>(dues.length ? [dues[0].id] : []);
  const total = dues.filter((d) => picked.includes(d.id)).reduce((n, d) => n + d.balance, 0);
  const [typed, setTyped] = useState<string | null>(null);
  const amount = typed ?? (total ? String(Math.round(total * 100) / 100) : "");
  const [paidOn, setPaidOn] = useState(todayIST);
  const [method, setMethod] = useState("bank");
  const [reference, setReference] = useState("");
  const [bank, setBank] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const needsBank = method === "cheque" || method === "cash_deposit";
  const ready = picked.length > 0 && Number(amount) > 0 && !!paidOn && reference.trim().length >= 4 && (!needsBank || !!bank.trim()) && !!file;

  const send = () => act.run(async () => {
    if (!file) return { ok: false, error: "Attach the proof." };
    const ticket = await signProofUpload(studentId, file.type, file.size);
    if (!ticket.ok) return ticket;
    const put = await fetch(ticket.uploadUrl, { method: "PUT", body: file, headers: { "content-type": file.type } });
    if (!put.ok) return { ok: false, error: "The file did not upload. Please try again." };
    return sendProof({ studentId, bills: picked, amount: Number(amount), paidOn, method, reference, bank: needsBank ? bank : "", key: ticket.key, token });
  }, onSent);

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="kc-label mb-2">What did you pay for *</legend>
        <div className="space-y-2">
          {dues.map((d) => (
            <Checkbox key={d.id} label={`${d.title}, ${money(d.balance)}, by ${day(d.dueDate)}`} checked={picked.includes(d.id)}
              onChange={() => { setTyped(null); setPicked((p) => (p.includes(d.id) ? p.filter((x) => x !== d.id) : [...p, d.id])); }} />
          ))}
        </div>
      </fieldset>
      <Field label="Amount paid *" htmlFor="pp-amount"><Input id="pp-amount" inputMode="decimal" required value={amount} onChange={(e) => setTyped(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
      <Field label="Paid on *" htmlFor="pp-date"><Input id="pp-date" type="date" required max={todayIST()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
      <Field label="How you paid *" htmlFor="pp-method"><Select id="pp-method" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(PROOF_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label={method === "cheque" ? "Cheque number *" : method === "cash_deposit" ? "Deposit slip number *" : "Transaction reference number *"} htmlFor="pp-ref"><Input id="pp-ref" required maxLength={40} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      {needsBank && <Field label="Bank *" htmlFor="pp-bank"><Input id="pp-bank" required maxLength={80} value={bank} onChange={(e) => setBank(e.target.value)} /></Field>}
      <Field label="Picture or PDF of the proof *" htmlFor="pp-file"><Input id="pp-file" type="file" required accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      {act.problem && <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{act.problem}</p>}
      <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send to the office" working="Sending" done="Sent" disabled={!ready || act.pending} onClick={send} />
    </div>
  );
}
