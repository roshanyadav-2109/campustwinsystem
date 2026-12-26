"use client";
import { useId, useState, useTransition } from "react";
import { Face, Btn, Fld, Input, Note } from "@/ui/parts";
import { Sign } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import { downloadPdf } from "@/lib/pdf";
import { decideFeeLetter, previewFeeLetter } from "@/app/dashboard/fees/actions";
import { PURPOSE_LABEL, feeLetterPdf, fmtDay, fmtMoney, type FeeLetterContent, type FeeLetterRequest } from "@/components/fees/shared";

const day = (iso: string) => fmtDay(iso.slice(0, 10));

function FeeLetterDownload({ letter }: { letter: FeeLetterRequest }) {
  const [busy, setBusy] = useState(false);
  if (letter.status !== "issued" || !letter.content || !letter.letterNo) return null;
  return (
    <Btn kind="primary" icon="download-simple" disabled={busy} onClick={async () => {
      setBusy(true);
      try { await downloadPdf(feeLetterPdf({ letterNo: letter.letterNo!, issuedOn: (letter.decidedAt ?? letter.createdAt).slice(0, 10), purpose: letter.purpose, addressedTo: letter.addressedTo, content: letter.content! })); }
      finally { setBusy(false); }
    }}>{busy ? "Making PDF" : "Download letter"}</Btn>
  );
}

const status = (l: FeeLetterRequest) => (l.status === "pending" ? "Waiting" : l.status === "issued" ? <span className="kc-word"><Sign kind="ok" size={18} />Issued</span> : "Not issued");

// ---------------------------------------------------------------------------
// Office: check, then issue or decline
// ---------------------------------------------------------------------------
function Summary({ c }: { c: FeeLetterContent }) {
  const R = "text-right tabular-nums";
  return (
    <>
      <table className="kc-table w-full">
        <tbody>
          {c.heads.map((h) => <tr key={h.name}><th scope="row">{h.name}</th><td className={R}>{fmtMoney(h.amount)}</td></tr>)}
          {c.transport && <tr><th scope="row">{c.transport.label}</th><td className={R}>{fmtMoney(c.transport.amount)}</td></tr>}
          {c.concessions.map((k) => <tr key={k.name}><th scope="row">Less: {k.name}</th><td className={R}>-{fmtMoney(k.amount)}</td></tr>)}
        </tbody>
        <tfoot><tr><th scope="row" className="text-left">Total for {c.year.name}</th><td className={R}>{fmtMoney(c.total)}</td></tr></tfoot>
      </table>
      {c.instalments.length > 0 ? (
        <table className="kc-table w-full"><tbody>
          {c.instalments.map((i) => <tr key={i.name}><th scope="row">{i.name}</th><td className="tabular-nums">{fmtDay(i.dueDate)}</td><td className={R}>{fmtMoney(i.amount)}</td></tr>)}
        </tbody></table>
      ) : <p>No instalments set for the year.</p>}
      <Facts facts={[["Paid", fmtMoney(c.paid)], ["Still to pay", fmtMoney(c.balance)], ["Parents", c.parents.join(", ")]]} />
    </>
  );
}

// A request, checked before it is issued or declined.
function PendingLetter({ letter }: { letter: FeeLetterRequest }) {
  const uid = useId();
  const [content, setContent] = useState<FeeLetterContent | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const look = () => start(async () => { setMsg(null); const r = await previewFeeLetter(letter.id); if (r.ok) setContent(r.content); else setMsg(r.error); });
  const decide = (issue: boolean) => start(async () => { setMsg(null); const r = await decideFeeLetter({ id: letter.id, issue, officeNote: note }); if (!r.ok) setMsg(r.error); });
  return (
    <>
      {!content && <Btn kind="primary" disabled={pending} onClick={look}>{pending ? "Loading" : "Check the letter"}</Btn>}
      {content && (
        <>
          <Summary c={content} />
          <Fld label="Note to the family" htmlFor={`${uid}-n`} hint="Needed if you do not issue it"><Input id={`${uid}-n`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Fld>
          <p>Figures are fixed when you issue. If they look wrong, correct the fee setup first.</p>
          <div className="flex flex-wrap gap-2">
            <Btn kind="primary" disabled={pending} onClick={() => decide(true)}>Issue and share</Btn>
            <Btn disabled={pending} onClick={() => decide(false)}>Do not issue</Btn>
          </div>
        </>
      )}
      {msg && <Note ok={false}>{msg}</Note>}
    </>
  );
}

export function OfficeFeeLetters({ letters }: { letters: FeeLetterRequest[] }) {
  const waiting = letters.filter((l) => l.status === "pending");
  // what waits first, then the issued and declined ones
  const all = [...waiting, ...letters.filter((l) => l.status !== "pending")];
  return (
    <Records label="Fee letters" search={all.length > 10 ? "Student or class" : undefined} none="No fee letters asked for yet."
      filters={all.length > 0 ? [{ key: "status", label: "Status", options: [{ value: "", label: "All" }, { value: "pending", label: "Waiting" }, { value: "issued", label: "Issued" }, { value: "declined", label: "Not issued" }] }] : []}
      columns={[{ label: "Student", width: "22%" }, { label: "Class" }, { label: "What for" }, { label: "Addressed to", width: "20%", wide: true }, { label: "Date" }, { label: "Status" }]}
      rows={all.map((l) => ({
        id: l.id, name: l.studentName, find: l.classLabel, tags: { status: l.status === "pending" || l.status === "issued" ? l.status : "declined" },
        cells: [<span key="n" className="flex items-center gap-3"><Face name={l.studentName} photo={l.photo} gender={l.gender} size={28} />{l.studentName}</span>, l.classLabel, PURPOSE_LABEL[l.purpose], l.addressedTo ?? "", day(l.status === "pending" ? l.createdAt : l.decidedAt ?? l.createdAt), <span key="s">{status(l)}</span>],
        body: (
          <>
            <Facts facts={[["Class", l.classLabel], ["What for", PURPOSE_LABEL[l.purpose]], ["Addressed to", l.addressedTo], ["Asked by", l.requestedName ?? "The family"], ["Asked on", day(l.createdAt)], ["Family's note", l.note],
              ["Status", status(l)], ["Letter number", l.status === "issued" ? l.letterNo : null], ["Decided on", l.status !== "pending" && l.decidedAt ? day(l.decidedAt) : null], ["Office's note", l.status !== "issued" ? l.officeNote : null]]} />
            {l.status === "pending" ? <PendingLetter letter={l} /> : <FeeLetterDownload letter={l} />}
          </>
        ),
      }))} />
  );
}
