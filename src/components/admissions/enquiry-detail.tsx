"use client";
// One enquiry, shown in the side drawer. Order follows the clerk's day: who to call,
// what was said, where it stands, then the seat and the admission, then the details.
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import Link from "@/components/ui/hover-link";
import { addFollowup, admitEnquiry, getAdmitOptions, updateEnquiry, makeOffer, waitlistApplication, withdrawOffer, offerLetterData, acceptAtOffice } from "@/app/dashboard/admissions/actions";
import { downloadPdf } from "@/lib/pdf";
import { offerLetterPdf } from "@/components/admissions/offer-letter";
import { DateField, NoteField, PickField, TextField } from "@/components/admissions/fields";
import { SaveLine, type Msg } from "@/components/admissions/ct-parts";
import {
  CLOSED_STATUSES, LIMITS, SOURCE_LABEL, STATUSES, STATUS_LABEL, fmtDate, todayIso, type Enquiry, type Followup, type StaffRef,
} from "@/components/admissions/shared";

const OFFER_STATUSES: string[] = ["offered", "accepted", "waitlisted", "declined"];

function Part({ title, children, first }: { title: string; children: React.ReactNode; first?: boolean }) {
  return (
    <section className={first ? "" : "mt-5 border-t border-[var(--ct-line)] pt-5"}>
      <h3 className="text-[14px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Detail({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      <dt className="ct-meta">{label}</dt>
      <dd className="mt-0.5 break-words text-[14px]">{children}</dd>
    </div>
  );
}
const dash = <span className="text-[var(--ct-faint)]">—</span>;

export function EnquiryDetail({
  enquiry, followups, staff, canEdit, onSaved,
}: {
  enquiry: Enquiry;
  followups: Followup[];
  staff: StaffRef[];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [status, setStatus] = useState<string>(enquiry.status);
  const [assignedTo, setAssignedTo] = useState<string>(enquiry.assignedTo ? String(enquiry.assignedTo) : "");
  const [nextFollowUp, setNextFollowUp] = useState<string>(enquiry.nextFollowUp ?? "");
  const [note, setNote] = useState("");
  const [noteNext, setNoteNext] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean; where: "main" | "note" } | null>(null);
  const [pending, start] = useTransition();

  const changed =
    status !== enquiry.status ||
    assignedTo !== (enquiry.assignedTo ? String(enquiry.assignedTo) : "") ||
    nextFollowUp !== (enquiry.nextFollowUp ?? "");

  function save() {
    setMsg(null);
    start(async () => {
      const res = await updateEnquiry(enquiry.id, { status, assignedTo: Number(assignedTo) || null, nextFollowUp });
      if (!res.ok) { setMsg({ text: res.error, ok: false, where: "main" }); return; }
      setMsg({ text: "Saved.", ok: true, where: "main" });
      onSaved();
    });
  }

  function saveNote() {
    setMsg(null);
    start(async () => {
      const res = await addFollowup(enquiry.id, { note, nextFollowUp: noteNext });
      if (!res.ok) { setMsg({ text: res.error, ok: false, where: "note" }); return; }
      if (noteNext) setNextFollowUp(noteNext);
      setNote(""); setNoteNext("");
      setMsg({ text: "Note added.", ok: true, where: "note" });
      onSaved();
    });
  }

  const showAdmittedHint = status === "admitted" || enquiry.status === "admitted";
  const today = todayIso();
  const callDue = !!enquiry.nextFollowUp && enquiry.nextFollowUp <= today && !CLOSED_STATUSES.includes(enquiry.status);

  return (
    <div className="pb-4">
      {/* Who to call */}
      <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[var(--ct-line)] bg-[var(--ct-sunk)] px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{enquiry.guardianName}</div>
          <div className="ct-meta truncate">
            {callDue
              ? <span className="ct-needs">Call {enquiry.nextFollowUp === today ? "today" : `since ${fmtDate(enquiry.nextFollowUp)}`}</span>
              : enquiry.nextFollowUp ? `Next call ${fmtDate(enquiry.nextFollowUp)}` : "No call planned"}
            {enquiry.assignedName ? ` · with ${enquiry.assignedName}` : ""}
          </div>
        </div>
        <a href={`tel:${enquiry.phone}`} className="ct-btn tabular-nums">Call {enquiry.phone}</a>
      </div>

      {/* What was said */}
      <Part title="Notes" first={false}>
        {canEdit && (
          <div className="mt-3 space-y-3">
            <NoteField label="After the call or visit" value={note} max={LIMITS.note} placeholder="What was discussed" onChange={setNote} />
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-48"><DateField label="Call again on" value={noteNext} onChange={setNoteNext} optional /></div>
              <button type="button" className="ct-btn ct-btn-primary" onClick={saveNote} disabled={pending || !note.trim()}>{pending ? "Saving…" : "Add note"}</button>
              {msg?.where === "note" && <SaveLine m={msg} className="pb-2" />}
            </div>
          </div>
        )}
        {followups.length === 0 ? (
          <p className="ct-meta mt-3">No notes yet.</p>
        ) : (
          <ol className="mt-4">
            {followups.map((f) => (
              <li key={f.id} className="relative border-l border-[var(--ct-line-strong)] pb-4 pl-4 last:pb-0">
                <span className="absolute -left-[4px] top-1.5 h-[7px] w-[7px] rounded-full bg-[var(--ct-text-2)]" aria-hidden />
                <div className="ct-meta">
                  {fmtDate(f.createdAt)} · {f.byName}
                  {f.nextFollowUp && <> · next call {fmtDate(f.nextFollowUp)}</>}
                </div>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px]">{f.note}</p>
              </li>
            ))}
          </ol>
        )}
      </Part>

      {/* Where it stands */}
      <Part title="Stage">
        {canEdit ? (
          <>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <PickField label="Status" value={status} onChange={setStatus}
                options={STATUSES.filter((s) => !OFFER_STATUSES.includes(s) || s === enquiry.status).map((s) => ({ value: s, label: STATUS_LABEL[s], disabled: OFFER_STATUSES.includes(s) }))} />
              <PickField label="Looked after by" value={assignedTo} onChange={setAssignedTo} none="No one yet"
                options={staff.map((s) => ({ value: String(s.id), label: s.name }))} />
              <DateField label="Next call" value={nextFollowUp} onChange={setNextFollowUp} optional />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" className="ct-btn" onClick={save} disabled={pending || !changed}>{pending ? "Saving…" : "Save"}</button>
              {msg?.where === "main" && <SaveLine m={msg} />}
            </div>
          </>
        ) : (
          <dl className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-3">
            <Detail label="Status">{STATUS_LABEL[enquiry.status]}</Detail>
            <Detail label="Looked after by">{enquiry.assignedName ?? "No one yet"}</Detail>
            <Detail label="Next call">{enquiry.nextFollowUp ? fmtDate(enquiry.nextFollowUp) : dash}</Detail>
          </dl>
        )}
      </Part>

      {/* The seat and the admission */}
      {enquiry.studentId ? (
        <Part title="Admitted">
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="ct-status ct-ok">Student and parent records created</span>
            <Link href={`/dashboard/students/${enquiry.studentId}`} className="ct-btn">Open profile</Link>
            {canEdit && <Link href={`/dashboard/fees?view=collect&student=${enquiry.studentId}`} prefetch={false} className="ct-btn ct-btn-primary">Collect fees</Link>}
          </div>
        </Part>
      ) : canEdit && enquiry.status !== "not_interested" ? (
        <>
          <OfferPanel enquiry={enquiry} onDone={onSaved} />
          <AdmitPanel enquiry={enquiry} onDone={onSaved} />
        </>
      ) : showAdmittedHint ? (
        <Part title="Admitted">
          <p className="ct-meta mt-2">
            Marked admitted before automatic admission. Add the student in{" "}
            <Link href="/dashboard/students/manage" className="ct-link">Students, Manage records</Link>.
          </p>
        </Part>
      ) : null}

      {/* The details */}
      <Part title="Details">
        <dl className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Detail label="Child">{enquiry.childName}</Detail>
          <Detail label="Date of birth">{enquiry.dateOfBirth ? fmtDate(enquiry.dateOfBirth) : dash}</Detail>
          <Detail label="Class sought">{enquiry.className}</Detail>
          <Detail label="Previous school">{enquiry.previousSchool ?? dash}</Detail>
          <Detail label="Email">{enquiry.email ?? dash}</Detail>
          <Detail label="Came by">{SOURCE_LABEL[enquiry.source]} · {fmtDate(enquiry.createdAt)}</Detail>
          <Detail label="Address" wide>{enquiry.address ?? dash}</Detail>
          {enquiry.message && (
            <Detail label={enquiry.source === "online" ? "Message from the family" : "Note"} wide>
              <span className="whitespace-pre-wrap">{enquiry.message}</span>
            </Detail>
          )}
        </dl>
      </Part>
    </div>
  );
}

// Offer a seat (held until a date), put on the waiting list, or withdraw an offer; the letter and the family's link.
function OfferPanel({ enquiry, onDone }: { enquiry: Enquiry; onDone: () => void }) {
  const [until, setUntil] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  const link = enquiry.publicToken && origin ? `${origin}/apply/status/${enquiry.publicToken}` : "";
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) onDone(); });
  const open = enquiry.status === "offered" || enquiry.status === "accepted";
  return (
    <Part title="Seat">
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {open ? (
          <span className={`ct-status ${enquiry.status === "accepted" ? "ct-ok" : "text-[var(--ct-text-2)]"}`}>
            Offer <span className="ct-code !text-inherit">{enquiry.offerNo}</span>
            {enquiry.status === "accepted" ? `, accepted · admit by ${fmtDate(enquiry.offerExpiresOn)}` : ` · open until ${fmtDate(enquiry.offerExpiresOn)}`}
          </span>
        ) : enquiry.status === "waitlisted" ? <span className="ct-status text-[var(--ct-text-2)]">On the waiting list · best score gets the next seat</span>
          : enquiry.status === "declined" ? <span className="ct-status text-[var(--ct-faint)]">Offer closed{enquiry.decisionNote ? `: ${enquiry.decisionNote}` : ""}</span>
          : <span className="ct-meta">No seat offered yet</span>}
        {!enquiry.feePaid && <span className="ct-meta">· Application fee not paid</span>}
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {!open && <>
          <div className="w-44"><DateField label="Open until" value={until} onChange={setUntil} optional /></div>
          <button type="button" className="ct-btn ct-btn-primary" disabled={pending} onClick={() => run(() => makeOffer(enquiry.id, until), "Seat offered. The family is told.")}>Offer a seat</button>
          {enquiry.status !== "waitlisted" && <button type="button" className="ct-btn" disabled={pending} onClick={() => run(() => waitlistApplication(enquiry.id), "On the waiting list. The family is told.")}>Waiting list</button>}
        </>}
        {open && <>
          <button type="button" className="ct-btn" disabled={pending} onClick={() => start(async () => { const d = await offerLetterData(enquiry.id); if (!d) { setMsg({ ok: false, text: "No offer to print." }); return; } await downloadPdf(offerLetterPdf(d, link)); })}>
            Offer letter
          </button>
          {enquiry.status === "offered" && <button type="button" className="ct-btn" disabled={pending} onClick={() => run(() => acceptAtOffice(enquiry.id), "Recorded: the family accepted at the office.")}>Accepted at the office</button>}
          <button type="button" className="ct-btn ct-btn-quiet" disabled={pending} onClick={() => run(() => withdrawOffer(enquiry.id, ""), "Offer withdrawn; the seat goes to the waiting list.")}>Withdraw offer</button>
        </>}
        {link && <button type="button" className="ct-btn ct-btn-quiet" onClick={() => { void navigator.clipboard?.writeText(link); setMsg({ ok: true, text: "The family's link is copied." }); }}>Copy family link</button>}
      </div>
      <SaveLine m={msg} className="mt-2" />
    </Part>
  );
}

// One step from enquiry to student: pick the section, confirm the suggested
// admission number, and the student, parent and class place are created.
function AdmitPanel({ enquiry, onDone }: { enquiry: Enquiry; onDone: () => void }) {
  const [opts, setOpts] = useState<{ sections: { id: number; name: string }[] } | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [admissionNo, setAdmissionNo] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    getAdmitOptions(enquiry.id).then((r) => {
      if (!live) return;
      if (!r.ok) { setMsg({ text: r.error, ok: false }); return; }
      setOpts({ sections: r.sections });
      if (r.sections[0]) setSectionId(String(r.sections[0].id));
      setAdmissionNo(r.suggestedAdmissionNo);
    });
    return () => { live = false; };
  }, [enquiry.id]);

  const [dup, setDup] = useState<string | null>(null);
  function admit(allowDuplicate = false) {
    setMsg(null);
    start(async () => {
      const res = await admitEnquiry(enquiry.id, { sectionId: Number(sectionId), admissionNo, rollNo, allowDuplicate });
      if (!res.ok) {
        if (res.duplicate) { setDup(res.error); return; }
        setMsg({ text: res.error, ok: false }); onDone(); return;
      }
      setDup(null);
      setMsg({ text: `${enquiry.childName} is now a student.`, ok: true });
      onDone();
    });
  }

  return (
    <Part title={`Admit ${enquiry.childName}`}>
      <p className="ct-meta mt-1">
        Adds the student and parent ({enquiry.guardianName}) to {enquiry.className}. Parent signs in with Google{enquiry.email ? ` as ${enquiry.email}` : " once an email is added"}.
      </p>
      {!opts ? (
        !msg && <div className="mt-3 grid gap-3 sm:grid-cols-3" aria-busy="true"><span className="ct-skel h-[58px]" /><span className="ct-skel h-[58px]" /><span className="ct-skel h-[58px]" /></div>
      ) : opts.sections.length === 0 ? (
        <p className="mt-3 text-[13px]">
          {enquiry.className} has no sections yet. <Link href="/dashboard/settings/classes" className="ct-link">Add one in Classes and subjects</Link>
        </p>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <PickField label="Section" value={sectionId} onChange={setSectionId}
            options={opts.sections.map((sec) => ({ value: String(sec.id), label: `${enquiry.className} ${sec.name}` }))} />
          <TextField label="Admission no." value={admissionNo} onChange={setAdmissionNo} />
          <TextField label="Roll no." value={rollNo} inputMode="numeric" onChange={setRollNo} optional />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {opts && opts.sections.length > 0 && (
          <button type="button" className="ct-btn ct-btn-primary" onClick={() => admit(false)} disabled={pending || !sectionId || !admissionNo.trim()}>
            {pending ? "Admitting…" : "Admit and create student"}
          </button>
        )}
        {dup && (
          <span role="alert" className="flex flex-wrap items-center gap-2">
            <span className="ct-status ct-warn">{dup}</span>
            <button type="button" className="ct-btn" disabled={pending} onClick={() => admit(true)}>It is a different child: admit</button>
          </span>
        )}
        <SaveLine m={msg} />
      </div>
    </Part>
  );
}
