"use client";
// Fees screens for mid-year joiners, sponsor shares, the refund quote, the cashier's day close,
// hostel rent and the fee controls (refund policy, "collects only" staff). Migrations 0646–0649. The forms stand in side panels.
import { useId, useState, useTransition } from "react";
import {
  billHostelRent, billJoiner, closeMyDay, refundQuote, reopenDay, saveSponsorShare, setCashierOnly, setHostelRent, setRefundPolicy, setSponsorStatus,
  type RefundQuote,
} from "@/app/dashboard/fees/actions";
import { fmtMoney, todayIST, type InvoiceView } from "@/components/fees/shared";
import { Btn, Card, Fld, Input, Note, Select } from "@/ui/parts";
import { Icon, Sign } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import type { DayClose, FeeControls, MyDay, SponsorShare } from "@/lib/data/fees";
import { StaffName } from "@/ui/student-name";

type Res = { ok: true } | { ok: false; error: string };
type Msg = { ok: boolean; text: string } | null;

function useRun() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Res>, okText: string, after?: () => void) => {
    setMsg(null);
    start(async () => { const r = await fn(); if (r.ok) { setMsg({ ok: true, text: okText }); after?.(); } else setMsg({ ok: false, text: r.error }); });
  };
  const note = msg && <Note ok={msg.ok}>{msg.text}</Note>;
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
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => billJoiner({ studentId, joinedOn: day, mode }), "Bills made"); }}>
      <p>Makes the bills of the instalments already raised. Bills already there are skipped.</p>
      <Fld label="Joining day" htmlFor={`${uid}-d`} hint="The bills are due at least 15 days after it."><Input required id={`${uid}-d`} type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Fld>
      <Fld label="Instalments already over" htmlFor={`${uid}-m`}>
        <Select id={`${uid}-m`} value={mode} onChange={(e) => setMode(e.target.value as "full" | "prorata")}>
          <option value="prorata">Leave them out</option><option value="full">Bill them in full</option>
        </Select>
      </Fld>
      <Btn type="submit" kind="primary" disabled={pending || !day}>Make bills</Btn>
      {note}
    </form>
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
    <div className="space-y-6">
      <p>The part of a bill somebody else pays. Until it is rejected it has no late fee, holds nothing back and is not asked from the family.</p>
      {shares.map((s) => (
        <section key={s.id} className="space-y-3 rounded-[8px] bg-panel p-5">
          <h3 className="flex justify-between gap-3 text-[14px] font-semibold"><span>{s.sponsor}</span><span className="tabular-nums">{fmtMoney(s.amount)}</span></h3>
          <Facts facts={[["Bill", title(s.invoiceId)], ["Status", s.status === "received" ? <span className="kc-word"><Sign kind="ok" size={18} />Received</span> : SHARE_LABEL[s.status] ?? s.status], ["Claim reference", s.claimRef], ["Note", s.note]]} />
          {(s.status === "expected" || s.status === "claimed") && (
            <>
              <div className="flex flex-wrap gap-2">
                {s.status === "expected" && <Btn size={28} className="bg-white!" disabled={pending} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "claimed" }), "Marked as claimed")}>Claimed</Btn>}
                <Btn size={28} className="bg-white!" disabled={pending} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "received" }), "Marked as received. Now collect it on the bill.")}>Received</Btn>
              </div>
              <div className="flex items-end gap-2">
                <Fld label="Why it was rejected" htmlFor={`${uid}-w${s.id}`} className="flex-1"><Input id={`${uid}-w${s.id}`} maxLength={300} value={why[s.id] ?? ""} onChange={(e) => setWhy((w) => ({ ...w, [s.id]: e.target.value }))} /></Fld>
                <Btn className="bg-white!" disabled={pending || !(why[s.id] ?? "").trim()} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "rejected", note: why[s.id] }), "Rejected: the student owes this again")}>Rejected</Btn>
              </div>
            </>
          )}
        </section>
      ))}
      {note}
      {open.length > 0 && (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (invoiceId) run(() => saveSponsorShare({ invoiceId, sponsor, amount: Number(amount), claimRef: ref }), "Saved", () => { setSponsor(""); setAmount(""); setRef(""); }); }}>
          {shares.length > 0 && <h3 className="t-h2">Add a share</h3>}
          <Fld label="Bill" htmlFor={`${uid}-i`}><Select required id={`${uid}-i`} value={invoiceId} onChange={(e) => setInvoiceId(Number(e.target.value) || "")}>
            {open.map((i) => <option key={i.id} value={i.id}>{i.title} ({fmtMoney(i.balance)})</option>)}</Select></Fld>
          <Fld label="Sponsor or scheme" htmlFor={`${uid}-s`}><Input required id={`${uid}-s`} value={sponsor} maxLength={120} placeholder="Post-matric scholarship" onChange={(e) => setSponsor(e.target.value)} /></Fld>
          <div className="grid grid-cols-2 gap-3">
            <Fld label="Amount" htmlFor={`${uid}-a`}><Input required id={`${uid}-a`} className="tabular-nums" type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Fld>
            <Fld label="Claim reference" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></Fld>
          </div>
          <Btn type="submit" kind="primary" disabled={pending || !invoiceId || !sponsor.trim() || !(Number(amount) > 0)}>Add share</Btn>
        </form>
      )}
    </div>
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
    <div className="space-y-6">
      <div className="flex items-end gap-2">
        <Fld label="Withdrawal day" htmlFor={`${uid}-d`} className="flex-1"><Input required id={`${uid}-d`} type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Fld>
        <Btn kind="primary" disabled={pending || !day} onClick={() => { setError(null); start(async () => { const r = await refundQuote({ studentId, on: day }); if (r.ok) setQuote(r.data); else { setQuote(null); setError(r.error); } }); }}>Work out</Btn>
      </div>
      {quote && (
        <>
          <p><b className="block text-[30px] font-semibold leading-9 tabular-nums">{fmtMoney(quote.refund)}</b>refund due, {quote.percent}% of {fmtMoney(quote.paid)} paid</p>
          <p>
            {quote.days_from_last_date >= 0 ? `${quote.days_from_last_date} days after` : `${-quote.days_from_last_date} days before`} the last admission date.
            Deposits {fmtMoney(quote.deposits)} in full{quote.processing_fee ? `, less ${fmtMoney(quote.processing_fee)} processing` : ""}.
          </p>
          <table className="kc-table w-full">
            <thead><tr><th scope="col">Bill</th><th scope="col" className="text-right">Paid</th><th scope="col" className="text-right">Refund</th></tr></thead>
            <tbody>{quote.bills.map((b) => <tr key={b.invoice_id}><th scope="row">{b.title}</th><td className="text-right tabular-nums">{fmtMoney(b.paid)}</td><td className="text-right tabular-nums">{fmtMoney(b.refund)}</td></tr>)}</tbody>
          </table>
          <p>Refund each bill (needs approval). Take processing off the largest bill.</p>
        </>
      )}
      {error && <Note ok={false}>{error}</Note>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cashier's day close
// ---------------------------------------------------------------------------
const Differs = ({ by }: { by: number | null }) => (by ? <span className="kc-word"><Icon name="warning-circle" size={18} />{fmtMoney(by)}</span> : null);

/** What the person at the counter took, the cash counted, and Close my day. */
export function CloseMyDay({ mine }: { mine: MyDay }) {
  const uid = useId();
  const [counted, setCounted] = useState("");
  const [noteText, setNoteText] = useState("");
  const { run, pending, note } = useRun();
  const diff = counted !== "" ? Math.round((Number(counted) - mine.cash) * 100) / 100 : null;
  if (mine.closed) return (
    <div className="space-y-4">
      <Facts facts={[["Status", <span key="s" className="kc-word"><Sign kind="ok" size={18} />Closed</span>], ["Counted", fmtMoney(mine.counted ?? 0)], ["In the system", fmtMoney(mine.cash)], ["Difference", mine.difference ? <Differs key="d" by={mine.difference} /> : null]]} />
      {note}
    </div>
  );
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => closeMyDay({ day: mine.day, counted: Number(counted), note: noteText }), "Day closed"); }}>
      <Facts facts={[["Cash in the system", <b key="c" className="tabular-nums">{fmtMoney(mine.cash)}</b>], ["Other modes", fmtMoney(mine.other)], ["Your entries", String(mine.receipts)]]} />
      <Fld label="Cash counted in the box" htmlFor={`${uid}-c`}><Input required id={`${uid}-c`} className="tabular-nums" type="number" min={0} step="0.01" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Fld>
      {diff !== null && Number.isFinite(diff) && <Note ok={diff === 0}>{diff === 0 ? "Matches" : `Differs by ${fmtMoney(diff)}`}</Note>}
      <Fld label="Note" htmlFor={`${uid}-n`} hint={diff ? "Needed when the cash differs" : undefined}><Input required={!!diff} id={`${uid}-n`} value={noteText} maxLength={300} onChange={(e) => setNoteText(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" disabled={pending || counted === ""}>Close my day</Btn>
      {note}
    </form>
  );
}

/** Who closed the counter that day. The principal, management or finance head can open a day again. */
export function DayCloses({ closes, canReopen }: { closes: DayClose[]; canReopen: boolean }) {
  const [reason, setReason] = useState<Record<number, string>>({});
  const { run, pending, note } = useRun();
  if (!closes.length) return null;
  return (
    <div className="mb-9">
      <Records label="Counters closed" title="Counters closed"
        columns={[{ label: "Name", width: "24%" }, { label: "Counted", align: "right" }, { label: "In the system", align: "right" }, { label: "Difference" }, { label: "Note", width: "24%", wide: true }, { label: "Status" }]}
        rows={closes.map((c) => ({
          id: c.id, name: c.staffName, cells: [<StaffName key="n" id={c.staffId} name={c.staffName} />, fmtMoney(c.counted), fmtMoney(c.systemCash), <Differs key="d" by={c.difference} />, c.note, c.status === "closed" ? <span key="s" className="kc-word"><Sign kind="ok" size={18} />Closed</span> : "Reopened"],
          body: (
            <>
              <Facts facts={[["Counted", fmtMoney(c.counted)], ["In the system", fmtMoney(c.systemCash)], ["Difference", c.difference ? fmtMoney(c.difference) : null], ["Note", c.note], ["Status", c.status === "closed" ? "Closed" : "Reopened"]]} />
              {canReopen && c.status === "closed" && (
                <div className="space-y-4">
                  <Fld label="Reason for reopening" htmlFor={`dc-${c.id}`}><Input required id={`dc-${c.id}`} maxLength={300} value={reason[c.id] ?? ""} onChange={(e) => setReason((r) => ({ ...r, [c.id]: e.target.value }))} /></Fld>
                  <Btn disabled={pending || !(reason[c.id] ?? "").trim()} onClick={() => run(() => reopenDay({ id: c.id, reason: reason[c.id] }), "Reopened")}>Reopen</Btn>
                </div>
              )}
              {note}
            </>
          ),
        }))} />
    </div>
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
  const rates = [{ id: null as number | null, name: "Every hostel" }, ...controls.hostels].filter((h) => h.id === null || rateOf(h.id));
  return (
    <div className="space-y-8">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => billHostelRent(month), "Hostel rent billed for the month"); }}>
        <p>One bill per resident a month, by days in bed. Anyone already billed is skipped.</p>
        <Fld label="Month" htmlFor={`${uid}-m`}><Input required id={`${uid}-m`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Fld>
        <Btn type="submit" kind="primary" disabled={pending || !month}>Bill the month</Btn>
      </form>
      {note}
      <section className="space-y-5">
        <h3 className="t-h2">Rent a month</h3>
        <Facts facts={rates.map((h) => [h.name, rateOf(h.id) ? fmtMoney(rateOf(h.id)!) : "No rate"])} />
        <Fld label="Hostel" htmlFor={`${uid}-h`}><Select id={`${uid}-h`} value={hostel} onChange={(e) => setHostel(Number(e.target.value) || "")}>
          <option value="">Every hostel</option>{controls.hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Fld>
        <Fld label="Rent a month" htmlFor={`${uid}-r`}><Input required id={`${uid}-r`} className="tabular-nums" type="number" min={0} step="0.01" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></Fld>
        <Btn disabled={pending || monthly === ""} onClick={() => run(() => setHostelRent({ hostelId: hostel === "" ? null : hostel, monthly: Number(monthly) }), "Rate saved")}>Save rate</Btn>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fee controls for the principal or finance head
// ---------------------------------------------------------------------------
export function FeeControlsCard({ controls, higherEd }: { controls: FeeControls; higherEd: boolean }) {
  const uid = useId();
  const [last, setLast] = useState(controls.lastAdmissionDate ?? "");
  const { run, pending, note } = useRun();
  if (!higherEd && !controls.office.length) return null;
  return (
    <section aria-label="Fee controls">
      <h2 className="t-h2 mb-4 text-ink-900">Fee controls</h2>
      <div className="flex flex-wrap items-start gap-4">
        {higherEd && (
          <Card title="Refund policy" className="w-full">
            <div className="flex items-end gap-2">
              <Fld label="Last date of admission" htmlFor={`${uid}-l`} className="flex-1"><Input required id={`${uid}-l`} type="date" value={last} onChange={(e) => setLast(e.target.value)} /></Fld>
              <Btn className="bg-white!" disabled={pending || !last} onClick={() => run(() => setRefundPolicy(last), "Refund policy saved")}>Save</Btn>
            </div>
            <table className="kc-table mt-5 w-full">
              <thead><tr><th scope="col">UGC refund, from this date</th><th scope="col" className="text-right">Paid back</th></tr></thead>
              <tbody>{UGC.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="text-right">{v}</td></tr>)}</tbody>
            </table>
            <p className="mt-3 text-[13px]">Processing of up to 5%, at most ₹5,000, comes off the 100%.</p>
          </Card>
        )}
        {controls.office.length > 0 && (
          <Card title="Who only collects" className="w-full">
            <table className="kc-table w-full">
              <thead><tr><th scope="col">Name</th><th scope="col">Now</th><th scope="col">Change to</th></tr></thead>
              <tbody>{controls.office.map((s) => (
                <tr key={s.id}><th scope="row">{s.name}</th><td className="whitespace-nowrap">{s.cashierOnly ? "Only collects" : "All office work"}</td>
                  <td><Btn size={28} disabled={pending} onClick={() => run(() => setCashierOnly({ staffId: s.id, on: !s.cashierOnly }), "Saved")}>{s.cashierOnly ? "Allow all office work" : "Only collects"}</Btn></td></tr>
              ))}</tbody>
            </table>
            <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Someone who only collects takes payments. Refunds, cancellations, waivers, concessions and sponsor shares stay with accounts.</p>
          </Card>
        )}
      </div>
      {note && <div className="mt-4">{note}</div>}
    </section>
  );
}
const UGC: [string, string][] = [["15 days or more before", "100%"], ["Up to the date", "90%"], ["15 days after", "80%"], ["30 days after", "50%"], ["Later", "Nothing"]];
