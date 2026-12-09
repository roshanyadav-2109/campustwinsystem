"use client";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/console/icons";
import { Card, Fld, Note } from "@/ui/parts";
import { downloadPdf } from "@/lib/pdf";
import { decideFeeLetter, previewFeeLetter, requestFeeLetter } from "@/app/dashboard/fees/actions";
import { PURPOSE_LABEL, feeLetterPdf, fmtDay, fmtMoney, type FeeLetterContent, type FeeLetterPurpose, type FeeLetterRequest } from "@/components/fees/shared";

const day = (iso: string) => fmtDay(iso.slice(0, 10));

export function FeeLetterDownload({ letter }: { letter: FeeLetterRequest }) {
  const [busy, setBusy] = useState(false);
  if (letter.status !== "issued" || !letter.content || !letter.letterNo) return null;
  return (
    <button type="button" className="ct-btn ct-btn-28" disabled={busy} onClick={async () => {
      setBusy(true);
      try { await downloadPdf(feeLetterPdf({ letterNo: letter.letterNo!, issuedOn: (letter.decidedAt ?? letter.createdAt).slice(0, 10), purpose: letter.purpose, addressedTo: letter.addressedTo, content: letter.content! })); }
      finally { setBusy(false); }
    }}><Icon name="download" size={14} /> {busy ? "Making PDF" : "Download letter"}</button>
  );
}

function LetterStatus({ l }: { l: FeeLetterRequest }) {
  if (l.status === "pending") return <span className="ct-status text-[12px]! text-[var(--ct-text-2)]">With the office</span>;
  if (l.status === "issued") return <span className="ct-status ct-ok text-[12px]!">Ready <span className="ct-code">{l.letterNo}</span></span>;
  return <span className="ct-status text-[12px]! text-[var(--ct-muted)]">Not issued</span>;
}

// ---------------------------------------------------------------------------
// Parent or student: ask for a letter, see what the office did
// ---------------------------------------------------------------------------
export function FamilyFeeLetters({ studentId, letters }: { studentId: number; letters: FeeLetterRequest[] }) {
  const uid = useId();
  const open = letters.find((l) => l.status === "pending");
  const [asking, setAsking] = useState(false);
  const [purpose, setPurpose] = useState<FeeLetterPurpose>("education_loan");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const send = () => {
    setMsg(null);
    start(async () => {
      const res = await requestFeeLetter({ studentId, purpose, addressedTo: to, note });
      if (res.ok) { setAsking(false); setTo(""); setNote(""); setMsg({ ok: true, text: "Sent. The office will share the letter here." }); }
      else setMsg({ ok: false, text: res.error });
    });
  };
  return (
    <Card title="Fee letter" meta="For a loan, visa or employer"
      right={!open && !asking && <button type="button" className="ct-btn" onClick={() => { setAsking(true); setMsg(null); }}>Ask for a fee letter</button>}>
      {asking && (
        <div className="mt-4 rounded-[8px] border border-[var(--ct-line)] p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Fld label="What is it for" htmlFor={`${uid}-p`}>
              <select required id={`${uid}-p`} className="ct-select w-full" value={purpose} onChange={(e) => setPurpose(e.target.value as FeeLetterPurpose)}>
                {(Object.keys(PURPOSE_LABEL) as FeeLetterPurpose[]).map((k) => <option key={k} value={k}>{PURPOSE_LABEL[k]}</option>)}
              </select>
            </Fld>
            <Fld label={purpose === "education_loan" ? "Bank or loan company" : "Addressed to (optional)"} htmlFor={`${uid}-t`}>
              <input required={purpose === "education_loan"} id={`${uid}-t`} className="ct-input w-full" value={to} maxLength={120} placeholder={purpose === "education_loan" ? "State Bank of India, Baner branch" : ""} onChange={(e) => setTo(e.target.value)} />
            </Fld>
          </div>
          <Fld label="Anything the office should know (optional)" htmlFor={`${uid}-n`} className="mt-3">
            <textarea id={`${uid}-n`} className="ct-input h-auto! w-full py-2!" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Fld>
          <div className="mt-3 flex gap-2">
            <button type="button" className="ct-btn ct-btn-primary" disabled={pending || (purpose === "education_loan" && !to.trim())} onClick={send}>{pending ? "Sending" : "Send request"}</button>
            <button type="button" className="ct-btn ct-btn-quiet" disabled={pending} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <div className="mt-3"><Note ok={msg.ok}>{msg.text}</Note></div>}
      {letters.length > 0 ? (
        <ul className="mt-3">
          {letters.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ct-line)] py-2.5">
              <div>
                <div className="text-[14px]">{PURPOSE_LABEL[l.purpose]}{l.addressedTo ? `, ${l.addressedTo}` : ""}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2"><span className="ct-meta">Asked {day(l.createdAt)}</span><LetterStatus l={l} />{l.officeNote && <span className="ct-meta">{l.officeNote}</span>}</div>
              </div>
              <FeeLetterDownload letter={l} />
            </li>
          ))}
        </ul>
      ) : !asking && <p className="ct-meta mt-3">No letters asked for yet. The office checks each one first.</p>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Office: check, then issue or decline
// ---------------------------------------------------------------------------
function Summary({ c }: { c: FeeLetterContent }) {
  return (
    <div className="grid gap-5 text-[13px] lg:grid-cols-2">
      <table className="ct-table text-[13px]!">
        <tbody>
          {c.heads.map((h) => <tr key={h.name}><td>{h.name}</td><td className="text-right tabular-nums">{fmtMoney(h.amount)}</td></tr>)}
          {c.transport && <tr><td>{c.transport.label}</td><td className="text-right tabular-nums">{fmtMoney(c.transport.amount)}</td></tr>}
          {c.concessions.map((k) => <tr key={k.name}><td>Less: {k.name}</td><td className="text-right tabular-nums">-{fmtMoney(k.amount)}</td></tr>)}
          <tr className="font-semibold"><td>Total for {c.year.name}</td><td className="text-right tabular-nums">{fmtMoney(c.total)}</td></tr>
        </tbody>
      </table>
      <div>
        {c.instalments.length > 0 ? (
          <table className="ct-table text-[13px]!"><tbody>
            {c.instalments.map((i) => <tr key={i.name}><td>{i.name}</td><td className="tabular-nums text-[var(--ct-text-2)]">{fmtDay(i.dueDate)}</td><td className="text-right tabular-nums">{fmtMoney(i.amount)}</td></tr>)}
          </tbody></table>
        ) : <p className="ct-meta">No instalments set for the year</p>}
        <p className="mt-3">Paid {fmtMoney(c.paid)} still to pay {fmtMoney(c.balance)}</p>
        {c.parents.length > 0 && <p className="ct-meta mt-1">Parents: {c.parents.join(", ")}</p>}
      </div>
    </div>
  );
}

function PendingLetter({ letter }: { letter: FeeLetterRequest }) {
  const uid = useId();
  const [content, setContent] = useState<FeeLetterContent | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const look = () => start(async () => { setMsg(null); const r = await previewFeeLetter(letter.id); if (r.ok) setContent(r.content); else setMsg(r.error); });
  const decide = (issue: boolean) => start(async () => { setMsg(null); const r = await decideFeeLetter({ id: letter.id, issue, officeNote: note }); if (!r.ok) setMsg(r.error); });
  return (
    <li className="border-t border-[var(--ct-line)] py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[14px]"><span className="font-medium">{letter.studentName}</span> <span className="ct-meta">{letter.classLabel}</span></div>
          <div className="ct-meta">{PURPOSE_LABEL[letter.purpose]}{letter.addressedTo ? `, ${letter.addressedTo}` : ""} asked by {letter.requestedName ?? "the family"} on {day(letter.createdAt)}</div>
          {letter.note && <div className="mt-0.5 text-[13px] text-[var(--ct-text-2)]">“{letter.note}”</div>}
        </div>
        {!content && <button type="button" className="ct-btn ct-btn-28" disabled={pending} onClick={look}>{pending ? "Loading" : "Check the letter"}</button>}
      </div>
      {content && (
        <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-4">
          <Summary c={content} />
          <Fld label="Note to the family (needed if you do not issue it)" htmlFor={`${uid}-n`} className="mt-4">
            <input id={`${uid}-n`} className="ct-input w-full" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </Fld>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="ct-btn ct-btn-primary" disabled={pending} onClick={() => decide(true)}>Issue and share</button>
            <button type="button" className="ct-btn ct-btn-quiet" disabled={pending} onClick={() => decide(false)}>Do not issue</button>
          </div>
          <p className="ct-meta mt-3">Figures are fixed when you issue. If they look wrong, correct the fee setup first.</p>
        </div>
      )}
      {msg && <div className="mt-2"><Note ok={false}>{msg}</Note></div>}
    </li>
  );
}

export function OfficeFeeLetters({ letters }: { letters: FeeLetterRequest[] }) {
  const waiting = letters.filter((l) => l.status === "pending");
  const done = letters.filter((l) => l.status !== "pending");
  return (
    <div className="flex flex-col gap-4">
      <Card icon="pulse" title="Waiting" right={waiting.length > 0 && <span className="ct-needs">{waiting.length} {waiting.length === 1 ? "request" : "requests"}</span>}>
        {waiting.length === 0 ? (
          <div className="flex items-center gap-3 pt-4">
            <span className="ct-clear is-check"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg></span>
            <div><div className="text-[15px] font-semibold">All caught up</div><div className="ct-meta">No fee letter requests waiting.</div></div>
          </div>
        ) : <ul className="mt-2">{waiting.map((l) => <PendingLetter key={l.id} letter={l} />)}</ul>}
      </Card>
      {done.length > 0 ? (
        <Card title="Issued and declined">
          <ul className="mt-2">{done.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ct-line)] py-2.5">
              <div>
                <div className="text-[14px]"><span className="font-medium">{l.studentName}</span> <span className="ct-meta">{l.classLabel}</span></div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
                  <span className="ct-meta">{PURPOSE_LABEL[l.purpose]}{l.addressedTo ? `, ${l.addressedTo}` : ""} {day(l.decidedAt ?? l.createdAt)}</span>
                  <LetterStatus l={l} />{l.status !== "issued" && l.officeNote && <span className="ct-meta">{l.officeNote}</span>}
                </div>
              </div>
              <FeeLetterDownload letter={l} />
            </li>
          ))}</ul>
        </Card>
      ) : null}
    </div>
  );
}
