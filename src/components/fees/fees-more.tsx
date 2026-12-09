"use client";
// Fees screens for mid-year joiners, sponsor shares, the refund quote, the cashier's day close,
// hostel rent and the fee controls (refund policy, "collects only" staff). Migrations 0646–0649.
import { useId, useState, useTransition } from "react";
import {
  billHostelRent, billJoiner, closeMyDay, refundQuote, reopenDay, saveSponsorShare, setCashierOnly, setHostelRent, setRefundPolicy, setSponsorStatus,
  type RefundQuote,
} from "@/app/dashboard/fees/actions";
import { fmtMoney, todayIST, type InvoiceView } from "@/components/fees/shared";
import { Card, Fig, Fld, Note } from "@/ui/parts";
import type { DayClose, FeeControls, MyDay, SponsorShare } from "@/lib/data/fees";

type Res = { ok: true } | { ok: false; error: string };
type Msg = { ok: boolean; text: string } | null;

function useRun() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Res>, okText: string, after?: () => void) => {
    setMsg(null);
    start(async () => { const r = await fn(); if (r.ok) { setMsg({ ok: true, text: okText }); after?.(); } else setMsg({ ok: false, text: r.error }); });
  };
  const note = msg && <div className="mt-3"><Note ok={msg.ok}>{msg.text}</Note></div>;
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
    <Card title="Joined mid-year" meta="Bills for instalments already raised">
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Fld label="Joining day" htmlFor={`${uid}-d`} className="w-40"><input required id={`${uid}-d`} className="ct-input w-full" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Fld>
        <Fld label="Instalments already over" htmlFor={`${uid}-m`} className="w-56">
          <select id={`${uid}-m`} className="ct-select w-full" value={mode} onChange={(e) => setMode(e.target.value as "full" | "prorata")}>
            <option value="prorata">Leave them out</option><option value="full">Bill them in full</option>
          </select>
        </Fld>
        <button type="button" className="ct-btn" disabled={pending || !day} onClick={() => run(() => billJoiner({ studentId, joinedOn: day, mode }), "Bills made")}>Make bills</button>
      </div>
      {note}
      <p className="ct-meta mt-3">Due at least 15 days after joining. Bills already there are skipped.</p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Sponsor and scholarship shares
// ---------------------------------------------------------------------------
const SHARE_LABEL: Record<string, string> = { expected: "Expected", claimed: "Claimed", received: "Received", rejected: "Rejected" };
const SHARE_TONE: Record<string, string> = { expected: "text-[var(--ct-muted)]", claimed: "text-[var(--ct-text-2)]", received: "ct-ok", rejected: "ct-warn" };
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
    <Card title="Sponsor or scholarship" meta="Paid by someone else">
      {shares.length > 0 && (
        <ul className="mt-3">{shares.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ct-line)] py-2.5">
            <div className="min-w-0">
              <div className="text-[14px]">{s.sponsor} <span className="tabular-nums font-medium">{fmtMoney(s.amount)}</span> <span className="ct-meta">on {title(s.invoiceId)}</span></div>
              <div className="mt-0.5 flex flex-wrap gap-x-2">
                <span className={`ct-status text-[12px]! ${SHARE_TONE[s.status] ?? ""}`}>{SHARE_LABEL[s.status] ?? s.status}</span>
                {s.claimRef && <span className="ct-meta">Ref. {s.claimRef}</span>}
                {s.note && <span className="ct-meta">{s.note}</span>}
              </div>
            </div>
            {(s.status === "expected" || s.status === "claimed") && (
              <div className="flex flex-wrap items-center gap-1">
                {s.status === "expected" && <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "claimed" }), "Marked as claimed")}>Claimed</button>}
                <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "received" }), "Marked as received. Now collect it on the bill.")}>Received</button>
                <input className="ct-input h-7! w-36 text-[13px]!" aria-label="Why it was rejected" placeholder="Why rejected" maxLength={300} value={why[s.id] ?? ""} onChange={(e) => setWhy((w) => ({ ...w, [s.id]: e.target.value }))} />
                <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending || !(why[s.id] ?? "").trim()} onClick={() => run(() => setSponsorStatus({ id: s.id, status: "rejected", note: why[s.id] }), "Rejected: the student owes this again")}>Rejected</button>
              </div>
            )}
          </li>
        ))}</ul>
      )}
      {open.length > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Fld label="Bill" htmlFor={`${uid}-i`}><select required id={`${uid}-i`} className="ct-select w-full" value={invoiceId} onChange={(e) => setInvoiceId(Number(e.target.value) || "")}>
            {open.map((i) => <option key={i.id} value={i.id}>{i.title} ({fmtMoney(i.balance)})</option>)}</select></Fld>
          <Fld label="Sponsor or scheme" htmlFor={`${uid}-s`}><input required id={`${uid}-s`} className="ct-input w-full" value={sponsor} maxLength={120} placeholder="Post-matric scholarship" onChange={(e) => setSponsor(e.target.value)} /></Fld>
          <Fld label="Amount" htmlFor={`${uid}-a`}><input required id={`${uid}-a`} className={`ct-input w-full tabular-nums`} type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Fld>
          <Fld label="Claim reference" htmlFor={`${uid}-r`}><input id={`${uid}-r`} className="ct-input w-full" value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></Fld>
          <div><button type="button" className="ct-btn" disabled={pending || !invoiceId || !sponsor.trim() || !(Number(amount) > 0)}
            onClick={() => invoiceId && run(() => saveSponsorShare({ invoiceId, sponsor, amount: Number(amount), claimRef: ref }), "Saved", () => { setSponsor(""); setAmount(""); setRef(""); })}>Add share</button></div>
        </div>
      )}
      {note}
      <p className="ct-meta mt-3">Until rejected, this part has no late fee, holds nothing back and is not asked from the family.</p>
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
    <Card title="Refund on withdrawal" meta="By the refund policy">
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Fld label="Withdrawal day" htmlFor={`${uid}-d`} className="w-40"><input required id={`${uid}-d`} className="ct-input w-full" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></Fld>
        <button type="button" className="ct-btn" disabled={pending || !day} onClick={() => { setError(null); start(async () => { const r = await refundQuote({ studentId, on: day }); if (r.ok) setQuote(r.data); else { setQuote(null); setError(r.error); } }); }}>Work out</button>
      </div>
      {quote && (
        <div className="mt-4">
          <div className="ct-meta">Refund due</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <Fig value={quote.refund} text={fmtMoney(quote.refund)} size={24} />
            <span className="ct-meta">{quote.percent}% of {fmtMoney(quote.paid)} paid</span>
          </div>
          <p className="ct-meta mt-2">
            {quote.days_from_last_date >= 0 ? `${quote.days_from_last_date} days after` : `${-quote.days_from_last_date} days before`} the last admission date.
            Deposits {fmtMoney(quote.deposits)} in full{quote.processing_fee ? `, less ${fmtMoney(quote.processing_fee)} processing` : ""}.
          </p>
          <ul className="mt-2 border-t border-[var(--ct-line)] text-[13px]">
            {quote.bills.map((b) => (
              <li key={b.invoice_id} className="flex gap-3 border-b border-[var(--ct-line)] py-1.5">
                <span className="flex-1">{b.title}</span><span className="tabular-nums">{fmtMoney(b.refund)}</span><span className="ct-meta w-28 text-right">of {fmtMoney(b.paid)}</span>
              </li>
            ))}
          </ul>
          <p className="ct-meta mt-2">Refund each bill (needs approval). Take processing off the largest bill.</p>
        </div>
      )}
      {error && <div className="mt-3"><Note ok={false}>{error}</Note></div>}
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
  const diff = mine && counted !== "" ? Math.round((Number(counted) - mine.cash) * 100) / 100 : null;
  return (
    <Card icon="fees" title="Close the counter">
      {mine && (mine.closed ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="ct-status ct-ok">Closed</span>
          <span className="ct-meta">Counted {fmtMoney(mine.counted ?? 0)}, system {fmtMoney(mine.cash)}</span>
          {mine.difference ? <span className="ct-needs">Difference {fmtMoney(mine.difference)}</span> : null}
        </div>
      ) : (
        <div className="mt-4">
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <div><div className="ct-mlabel">Cash in the system</div><div className="mt-1.5"><Fig value={mine.cash} text={fmtMoney(mine.cash)} size={24} kind="in" money="in" /></div></div>
            <div><div className="ct-mlabel">Other modes</div><div className="mt-1.5"><Fig value={mine.other} text={fmtMoney(mine.other)} size={18} /></div></div>
            <div><div className="ct-mlabel">Your entries</div><div className="mt-1.5"><Fig value={mine.receipts} text={String(mine.receipts)} size={18} /></div></div>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Fld label="Cash counted in the box" htmlFor={`${uid}-c`} className="w-48"><input required id={`${uid}-c`} className={`ct-input w-full tabular-nums`} type="number" min={0} step="0.01" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Fld>
            {diff !== null && Number.isFinite(diff) && (
              <span className={`mb-2 ${diff === 0 ? "ct-status ct-ok" : "ct-needs"}`}>{diff === 0 ? "Matches" : `Differs by ${fmtMoney(diff)}`}</span>
            )}
            <Fld label={diff ? "Note (needed when it differs)" : "Note"} htmlFor={`${uid}-n`} className="min-w-[200px] flex-1"><input required={!!diff} id={`${uid}-n`} className="ct-input w-full" value={noteText} maxLength={300} onChange={(e) => setNoteText(e.target.value)} /></Fld>
            <button type="button" className="ct-btn ct-btn-primary" disabled={pending || counted === ""} onClick={() => run(() => closeMyDay({ day: mine.day, counted: Number(counted), note: noteText }), "Day closed")}>Close my day</button>
          </div>
        </div>
      ))}
      {closes.length > 0 && (
        <ul className="mt-4">{closes.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ct-line)] py-2.5 text-[13px]">
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">{c.staffName}</span>
              <span className="ct-meta">Counted {fmtMoney(c.counted)} system {fmtMoney(c.systemCash)}</span>
              {c.difference ? <span className="ct-needs">Difference {fmtMoney(c.difference)}</span> : null}
              {c.note && <span className="ct-meta">{c.note}</span>}
              <span className={`ct-status text-[12px]! ${c.status === "closed" ? "ct-ok" : "text-[var(--ct-muted)]"}`}>{c.status === "closed" ? "Closed" : "Reopened"}</span>
            </span>
            {canReopen && c.status === "closed" && (
              <span className="flex items-center gap-1.5">
                <input className="ct-input h-7! w-40 text-[13px]!" aria-label="Reason for reopening" placeholder="Reason" maxLength={300} value={reason[c.id] ?? ""} onChange={(e) => setReason((r) => ({ ...r, [c.id]: e.target.value }))} />
                <button type="button" className="ct-btn ct-btn-quiet ct-btn-28" disabled={pending || !(reason[c.id] ?? "").trim()} onClick={() => run(() => reopenDay({ id: c.id, reason: reason[c.id] }), "Reopened")}>Reopen</button>
              </span>
            )}
          </li>
        ))}</ul>
      )}
      {!mine && !closes.length && <p className="ct-meta mt-3">Nobody has closed this day yet.</p>}
      {note}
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
  const rates = [{ id: null as number | null, name: "Every hostel" }, ...controls.hostels].filter((h) => h.id === null || rateOf(h.id));
  return (
    <Card title="Hostel rent" meta="From the room allocations">
      <ul className="mt-3">
        {rates.map((h) => (
          <li key={h.id ?? "all"} className="flex items-center gap-3 border-t border-[var(--ct-line)] py-2 text-[13px]">
            <span className="flex-1">{h.name}</span>
            {rateOf(h.id) ? <span className="tabular-nums">{fmtMoney(rateOf(h.id)!)} a month</span> : <span className="text-[var(--ct-faint)]">No rate</span>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Fld label="Hostel" htmlFor={`${uid}-h`} className="w-44"><select id={`${uid}-h`} className="ct-select w-full" value={hostel} onChange={(e) => setHostel(Number(e.target.value) || "")}>
          <option value="">Every hostel</option>{controls.hostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></Fld>
        <Fld label="Rent a month" htmlFor={`${uid}-r`} className="w-32"><input required id={`${uid}-r`} className={`ct-input w-full tabular-nums`} type="number" min={0} step="0.01" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></Fld>
        <button type="button" className="ct-btn" disabled={pending || monthly === ""} onClick={() => run(() => setHostelRent({ hostelId: hostel === "" ? null : hostel, monthly: Number(monthly) }), "Rate saved")}>Save rate</button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-[var(--ct-line)] pt-4">
        <Fld label="Month" htmlFor={`${uid}-m`} className="w-44"><input required id={`${uid}-m`} className="ct-input w-full" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Fld>
        <button type="button" className="ct-btn ct-btn-primary" disabled={pending || !month} onClick={() => run(() => billHostelRent(month), "Hostel rent billed for the month")}>Bill the month</button>
      </div>
      {note}
      <p className="ct-meta mt-3">One bill per resident a month, by days in bed. Anyone already billed is skipped.</p>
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
  if (!higherEd && !controls.office.length) return null;
  return (
    <Card icon="settings" title="Fee controls" meta="Principal or finance head">
      {higherEd && (
        <div className="mt-4">
          <div className="flex flex-wrap items-end gap-3">
            <Fld label="Last date of admission" htmlFor={`${uid}-l`} className="w-48"><input required id={`${uid}-l`} className="ct-input w-full" type="date" value={last} onChange={(e) => setLast(e.target.value)} /></Fld>
            <button type="button" className="ct-btn" disabled={pending || !last} onClick={() => run(() => setRefundPolicy(last), "Refund policy saved")}>Save</button>
          </div>
          <p className="ct-meta mt-2">UGC refund slabs from this date: 15+ days before 100% (less up to 5% processing, at most Rs 5,000), up to the date 90%, 15 days after 80%, 30 days after 50%, later nothing.</p>
        </div>
      )}
      {controls.office.length > 0 && (
        <div className="mt-4">
          <div className="text-[13px] font-semibold">Collects only</div>
          <p className="ct-meta">Takes payments. Refunds, cancellations, waivers, concessions and sponsor shares stay with accounts.</p>
          <ul className="mt-2">{controls.office.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 border-t border-[var(--ct-line)] py-2 text-[13px]">
              <span>{s.name}{s.cashierOnly && <span className="ct-meta ml-2">Collects only</span>}</span>
              <button type="button" className="ct-btn ct-btn-28" disabled={pending} onClick={() => run(() => setCashierOnly({ staffId: s.id, on: !s.cashierOnly }), "Saved")}>{s.cashierOnly ? "Allow all office work" : "Collects only"}</button>
            </li>
          ))}</ul>
        </div>
      )}
      {note}
    </Card>
  );
}
