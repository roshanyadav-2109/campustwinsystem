"use client";
// Fees screens for mid-year joiners, sponsor shares, the refund quote, the cashier's day close,
// hostel rent and the fee controls (refund policy, "collects only" staff). Migrations 0646–0649.
import { useId, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  billHostelRent, billJoiner, closeMyDay, refundQuote, reopenDay, saveSponsorShare, setCashierOnly, setHostelRent, setRefundPolicy, setSponsorStatus,
  type RefundQuote,
} from "@/app/dashboard/fees/actions";
import { fmtMoney, todayIST, type InvoiceView } from "@/components/fees/shared";
import type { DayClose, FeeControls, MyDay, SponsorShare } from "@/lib/data/fees";

const ERR = "text-[13px] text-down";
const OK = "text-[13px] font-medium text-up";
type Res = { ok: true } | { ok: false; error: string };
type Msg = { ok: boolean; text: string } | null;

function useRun() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Res>, okText: string, after?: () => void) => {
    setMsg(null);
    start(async () => { const r = await fn(); if (r.ok) { setMsg({ ok: true, text: okText }); after?.(); } else setMsg({ ok: false, text: r.error }); });
  };
  const note = msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? OK : ERR}>{msg.text}</p>;
  return { run, pending, note };
}

// ---------------------------------------------------------------------------
// A student who joined mid-year
// ---------------------------------------------------------------------------
export function JoinerBilling({ studentId }: { studentId: number }) {
  const uid = useId();
  const [day, setDay] = useState(todayIST());
  const [mode, setMode] = useState<"full" | "prorata">("prorata");
  const { run, pending, note } = useRun();
  return (
    <Card>
      <CardHeader eyebrow="Joined mid-year" title="Bill the instalments already raised" />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44"><Field label="Joining day" htmlFor={`${uid}-d`}><Input id={`${uid}-d`} type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field></div>
          <div className="w-64"><Field label="Instalments already over" htmlFor={`${uid}-m`}>
            <Select id={`${uid}-m`} value={mode} onChange={(e) => setMode(e.target.value as "full" | "prorata")}>
              <option value="prorata">Leave them out (pro-rata)</option><option value="full">Bill them in full</option>
            </Select></Field></div>
          <Button disabled={pending || !day} onClick={() => run(() => billJoiner({ studentId, joinedOn: day, mode }), "Bills made for this student.")}>Make bills</Button>
        </div>
        {note}
        <p className="text-[12px] text-muted">One-time heads such as the admission fee are billed once. Due dates are never earlier than 15 days after joining. Bills the student already has are skipped.</p>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Sponsor and scholarship shares
// ---------------------------------------------------------------------------
const SHARE_LABEL: Record<string, string> = { expected: "Expected", claimed: "Claimed", received: "Received", rejected: "Rejected" };
export function SponsorShares({ shares, invoices }: { shares: SponsorShare[]; invoices: InvoiceView[] }) {
  const uid = useId();
  const open = invoices.filter((i) => i.balance > 0 && i.status !== "cancelled");
  const [invoiceId, setInvoiceId] = useState<number | "">(open[0]?.id ?? "");
  const [sponsor, setSponsor] = useState("");
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [why, setWhy] = useState<Record<number, string>>({});
  const { run, pending, note } = useRun();
  const title = (id: number) => invoices.find((i) => i.id === id)?.title ?? "Bill";
  if (!shares.length && !open.length) return null;
  return (
    <Card>
      <CardHeader eyebrow="Paid by someone else" title="Sponsor and scholarship shares" />
      <CardBody className="space-y-3">
        {shares.length > 0 && (
          <ul>{shares.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair py-2 last:border-0">
              <div className="min-w-0">
                <div className="text-[14px] text-ink-900">{s.sponsor} · <span className="tabular">{fmtMoney(s.amount)}</span> <span className="text-ink-500">on {title(s.invoiceId)}</span></div>
                <div className="text-[12px] text-ink-500">{SHARE_LABEL[s.status] ?? s.status}{s.claimRef ? ` · Ref. ${s.claimRef}` : ""}{s.note ? ` · ${s.note}` : ""}</div>
              </div>
              {(s.status === "expected" || s.status === "claimed") && (
                <div className="flex flex-wrap items-center gap-2">
                  {s.status === "expected" && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "claimed" }), "Marked as claimed.")}>Claimed</Button>}
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "received" }), "Marked as received. Record the payment on the bill.")}>Received</Button>
                  <Input className="h-8 w-40" aria-label="Why it was rejected" placeholder="Why rejected" maxLength={300} value={why[s.id] ?? ""} onChange={(e) => setWhy((w) => ({ ...w, [s.id]: e.target.value }))} />
                  <Button size="sm" variant="ghost" disabled={pending || !(why[s.id] ?? "").trim()} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "rejected", note: why[s.id] }), "Rejected: the student owes this again.")}>Rejected</Button>
                </div>
              )}
            </li>
          ))}</ul>
        )}
        {open.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-48"><Field label="Bill" htmlFor={`${uid}-i`}><Select id={`${uid}-i`} value={invoiceId} onChange={(e) => setInvoiceId(Number(e.target.value) || "")}>
              {open.map((i) => <option key={i.id} value={i.id}>{i.title} ({fmtMoney(i.balance)})</option>)}</Select></Field></div>
            <div className="w-56"><Field label="Sponsor or scheme" htmlFor={`${uid}-s`}><Input id={`${uid}-s`} value={sponsor} maxLength={120} placeholder="Post-matric scholarship" onChange={(e) => setSponsor(e.target.value)} /></Field></div>
            <div className="w-32"><Field label="Amount" htmlFor={`${uid}-a`}><Input id={`${uid}-a`} type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field></div>
            <div className="w-40"><Field label="Claim reference" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></Field></div>
            <Button disabled={pending || !invoiceId || !sponsor.trim() || !(Number(amount) > 0)}
              onClick={() => invoiceId && run(() => saveSponsorShare({ invoiceId, sponsor, amount: Number(amount), claimRef: ref }), "Sponsor share saved.", () => { setSponsor(""); setAmount(""); setRef(""); })}>Add</Button>
          </div>
        )}
        {note}
        <p className="text-[12px] text-muted">The sponsor&apos;s part gets no late fee, does not hold back hall tickets or registration, and is not asked from the family, until the claim is rejected.</p>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Refund quote (cancelled admission or withdrawal)
// ---------------------------------------------------------------------------
export function RefundQuoteCard({ studentId }: { studentId: number }) {
  const uid = useId();
  const [day, setDay] = useState(todayIST());
  const [quote, setQuote] = useState<RefundQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader eyebrow="Admission cancelled or withdrawn" title="Refund by the refund policy" />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44"><Field label="Withdrawal day" htmlFor={`${uid}-d`}><Input id={`${uid}-d`} type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Field></div>
          <Button variant="subtle" disabled={pending || !day} onClick={() => { setError(null); start(async () => { const r = await refundQuote({ studentId, on: day }); if (r.ok) setQuote(r.data); else { setQuote(null); setError(r.error); } }); }}>Work out</Button>
        </div>
        {quote && (
          <div className="space-y-1 text-[13px] text-ink-700">
            <p><span className="font-semibold text-ink-900">{quote.percent}%</span> of fees paid ({quote.days_from_last_date >= 0 ? `${quote.days_from_last_date} days after` : `${-quote.days_from_last_date} days before`} the last date of admission). Deposits {fmtMoney(quote.deposits)} in full{quote.processing_fee ? `, less processing ${fmtMoney(quote.processing_fee)}` : ""}.</p>
            <p>Refund due: <span className="font-semibold tabular text-ink-900">{fmtMoney(quote.refund)}</span> of {fmtMoney(quote.paid)} paid.</p>
            <ul className="text-[12px] text-ink-500">{quote.bills.map((b) => <li key={b.invoice_id}>{b.title}: {fmtMoney(b.refund)} of {fmtMoney(b.paid)}</li>)}</ul>
            <p className="text-[12px] text-muted">Use Refund on each bill (approval needed). Take the processing fee off the largest bill.</p>
          </div>
        )}
        {error && <p role="alert" className={ERR}>{error}</p>}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Cashier's day close
// ---------------------------------------------------------------------------
export function DayCloseCard({ mine, closes, canReopen }: { mine: MyDay | null; closes: DayClose[]; canReopen: boolean }) {
  const uid = useId();
  const [counted, setCounted] = useState("");
  const [noteText, setNoteText] = useState("");
  const [reason, setReason] = useState<Record<number, string>>({});
  const { run, pending, note } = useRun();
  return (
    <Card>
      <CardHeader eyebrow="Close the counter" title="Cash count" />
      <CardBody className="space-y-3">
        {mine && (mine.closed ? (
          <p className="text-[13px] text-ink-700">You closed this day: counted {fmtMoney(mine.counted ?? 0)} against {fmtMoney(mine.cash)} in the system{mine.difference ? ` (difference ${fmtMoney(mine.difference)})` : ""}.</p>
        ) : (
          <div className="space-y-2">
            <p className="text-[13px] text-ink-700">You entered {mine.receipts} {mine.receipts === 1 ? "entry" : "entries"} on this day: cash {fmtMoney(mine.cash)}, other modes {fmtMoney(mine.other)}.</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-36"><Field label="Cash counted" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} type="number" min={0} step="0.01" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field></div>
              <div className="min-w-0 flex-1"><Field label="Note (needed if it differs)" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={noteText} maxLength={300} onChange={(e) => setNoteText(e.target.value)} /></Field></div>
              <Button disabled={pending || counted === ""} onClick={() => run(() => closeMyDay({ day: mine.day, counted: Number(counted), note: noteText }), "Day closed.")}>Close my day</Button>
            </div>
          </div>
        ))}
        {closes.length > 0 && (
          <ul>{closes.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-hair py-2 text-[13px]">
              <span>{c.staffName}: counted {fmtMoney(c.counted)}, system {fmtMoney(c.systemCash)}{c.difference ? `, difference ${fmtMoney(c.difference)}` : ""}{c.note ? ` · ${c.note}` : ""} · {c.status === "closed" ? "Closed" : "Reopened"}</span>
              {canReopen && c.status === "closed" && (
                <span className="flex items-center gap-2">
                  <Input className="h-8 w-44" aria-label="Reason for reopening" placeholder="Reason" maxLength={300} value={reason[c.id] ?? ""} onChange={(e) => setReason((r) => ({ ...r, [c.id]: e.target.value }))} />
                  <Button size="sm" variant="ghost" disabled={pending || !(reason[c.id] ?? "").trim()} onClick={() => run(() => reopenDay({ id: c.id, reason: reason[c.id] }), "Reopened.")}>Reopen</Button>
                </span>
              )}
            </li>
          ))}</ul>
        )}
        {note}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Hostel rent (from the hostel allocations kept in Operations)
// ---------------------------------------------------------------------------
export function HostelRentCard({ controls }: { controls: FeeControls }) {
  const uid = useId();
  const [hostel, setHostel] = useState<number | "">("");
  const [monthly, setMonthly] = useState("");
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const { run, pending, note } = useRun();
  if (!controls.hostels.length) return null;
  const rateOf = (id: number | null) => controls.rents.find((r) => r.hostelId === id)?.monthly;
  return (
    <Card className="max-w-2xl">
      <CardHeader eyebrow="Hostel" title="Hostel rent from the room allocations" />
      <CardBody className="space-y-3">
        <ul className="text-[13px] text-ink-700">
          <li>Every hostel: {rateOf(null) ? `${fmtMoney(rateOf(null)!)} a month` : "no rate"}</li>
          {controls.hostels.map((h) => rateOf(h.id) ? <li key={h.id}>{h.name}: {fmtMoney(rateOf(h.id)!)} a month</li> : null)}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-48"><Field label="Hostel" htmlFor={`${uid}-h`}><Select id={`${uid}-h`} value={hostel} onChange={(e) => setHostel(Number(e.target.value) || "")}>
            <option value="">Every hostel</option>{controls.hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Field></div>
          <div className="w-36"><Field label="Rent a month" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} type="number" min={0} step="0.01" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></Field></div>
          <Button variant="subtle" disabled={pending || monthly === ""} onClick={() => run(() => setHostelRent({ hostelId: hostel === "" ? null : hostel, monthly: Number(monthly) }), "Rate saved.")}>Save rate</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-44"><Field label="Month" htmlFor={`${uid}-m`}><Input id={`${uid}-m`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field></div>
          <Button disabled={pending || !month} onClick={() => run(() => billHostelRent(month), "Hostel rent billed for the month.")}>Bill the month</Button>
        </div>
        {note}
        <p className="text-[12px] text-muted">One bill per resident per month, pro-rata by the days a bed was held. Running it again bills only residents not yet billed.</p>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Fee controls for the principal or finance head
// ---------------------------------------------------------------------------
export function FeeControlsCard({ controls, higherEd }: { controls: FeeControls; higherEd: boolean }) {
  const uid = useId();
  const [last, setLast] = useState(controls.lastAdmissionDate ?? "");
  const { run, pending, note } = useRun();
  return (
    <Card>
      <CardHeader eyebrow="Principal or finance head" title="Fee controls" />
      <CardBody className="space-y-3">
        {higherEd && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-48"><Field label="Last date of admission" htmlFor={`${uid}-l`}><Input id={`${uid}-l`} type="date" value={last} onChange={(e) => setLast(e.target.value)} /></Field></div>
            <Button variant="subtle" disabled={pending || !last} onClick={() => run(() => setRefundPolicy(last), "Refund policy saved.")}>Save</Button>
            <p className="w-full text-[12px] text-muted">Refunds on withdrawal follow the UGC slabs from this date: 15+ days before 100% (less up to 5% processing, at most Rs 5,000), up to the date 90%, 15 days after 80%, 30 days after 50%, later nothing.</p>
          </div>
        )}
        {controls.office.length > 0 && (
          <div>
            <p className="text-[13px] font-semibold text-ink-900">Collects only</p>
            <p className="text-[12px] text-muted">These staff can take payments, but refunds, cancellations, waivers, concessions and sponsor shares stay with the accounts office.</p>
            <ul>{controls.office.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 border-b border-hair py-1.5 text-[13px] last:border-0">
                <span>{s.name}{s.cashierOnly ? " · collects only" : ""}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setCashierOnly({ staffId: s.id, on: !s.cashierOnly }), "Saved.")}>{s.cashierOnly ? "Allow all office work" : "Collects only"}</Button>
              </li>
            ))}</ul>
          </div>
        )}
        {note}
      </CardBody>
    </Card>
  );
}
