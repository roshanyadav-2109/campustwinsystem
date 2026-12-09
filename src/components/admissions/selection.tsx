"use client";
// Selection (desktop): pick a class, see its seats filling up and the merit list, then work
// through applicants (score, application fee, test or interview, documents) in one register.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Icon } from "@/components/console/icons";
import { PickField, TextField } from "@/components/admissions/fields";
import { AdmCard, SaveLine, type Msg } from "@/components/admissions/ct-parts";
import { setSeats, saveApplicant, addSlot, signAdmissionDoc, recordAdmissionDoc, admissionDocLink } from "@/app/dashboard/admissions/selection/actions";

export type SeatRow = { class_id: number; class_name: string; seats: number | null; taken: number; available: number | null };
export type SlotRow = { id: number; kind: "test" | "interview"; class_id: number | null; starts_at: string; venue: string | null; capacity: number; used: number };
export type MeritRow = { enquiry_id: number; rank: number; child_name: string; score: number; sibling: boolean; enquired_on: string; status: string; within_seats: boolean };
export type Applicant = { id: number; child_name: string; guardian_name: string; phone: string; status: string; score: number | null; score_note: string | null;
  app_fee_amount: number | null; app_fee_paid_on: string | null; app_fee_ref: string | null; created_at: string;
  docs: { id: number; kind: string }[]; bookings: { slot_id: number; kind: string }[] };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const num = (n: number) => Number(n).toLocaleString("en-IN");
const DOC_KINDS = ["Birth certificate", "Aadhaar", "Previous report card", "Transfer certificate", "Photo", "Caste certificate", "Other"];
const cell = "ct-input !h-8 !text-[13px]";
const cellSel = "ct-select !h-8 !text-[13px]";

function ApplicantRow({ a, slots, canEdit }: { a: Applicant; slots: SlotRow[]; canEdit: boolean }) {
  const [score, setScore] = useState(a.score == null ? "" : String(Number(a.score)));
  const [note, setNote] = useState(a.score_note ?? "");
  const [fee, setFee] = useState(a.app_fee_amount == null ? "" : String(Number(a.app_fee_amount)));
  const [feeOn, setFeeOn] = useState(a.app_fee_paid_on ?? "");
  const [feeRef, setFeeRef] = useState(a.app_fee_ref ?? "");
  const [testSlot, setTestSlot] = useState<number | "">(a.bookings.find((b) => b.kind === "test")?.slot_id ?? "");
  const [interviewSlot, setInterviewSlot] = useState<number | "">(a.bookings.find((b) => b.kind === "interview")?.slot_id ?? "");
  const slotOptions = (kind: "test" | "interview", current: number | "") => slots.filter((s) => s.kind === kind).map((s) => (
    <option key={s.id} value={s.id} disabled={s.used >= s.capacity && s.id !== current}>{when(s.starts_at)}{s.venue ? `, ${s.venue}` : ""} ({s.used}/{s.capacity})</option>));
  const [docKind, setDocKind] = useState("Birth certificate");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <tr className="align-top">
      <td className="!pt-2.5">
        <span className="block font-medium">{a.child_name}</span>
        <span className="ct-meta block">{a.guardian_name} <span className="tabular-nums">{a.phone}</span></span>
      </td>
      <td>
        <input className={`${cell} w-20 tabular-nums`} aria-label={`${a.child_name}: score`} inputMode="decimal" disabled={!canEdit} value={score} onChange={(e) => setScore(e.target.value)} />
        <input className={`${cell} mt-1 block w-40`} aria-label={`${a.child_name}: score note`} placeholder="Note" disabled={!canEdit} value={note} onChange={(e) => setNote(e.target.value)} />
      </td>
      <td>
        <input className={`${cell} w-24 tabular-nums`} aria-label={`${a.child_name}: application fee`} inputMode="decimal" placeholder="₹" disabled={!canEdit} value={fee} onChange={(e) => setFee(e.target.value)} />
        <input type="date" className={`${cell} mt-1 block w-36`} aria-label={`${a.child_name}: fee paid on`} disabled={!canEdit} value={feeOn} onChange={(e) => setFeeOn(e.target.value)} />
        <input className={`${cell} mt-1 block w-36`} aria-label={`${a.child_name}: fee receipt`} placeholder="Receipt / UPI ref" disabled={!canEdit} value={feeRef} onChange={(e) => setFeeRef(e.target.value)} />
      </td>
      <td>
        <select className={`${cellSel} block w-52`} aria-label={`${a.child_name}: test slot`} disabled={!canEdit} value={testSlot} onChange={(e) => setTestSlot(e.target.value ? Number(e.target.value) : "")}>
          <option value="">No test</option>{slotOptions("test", testSlot)}</select>
        <select className={`${cellSel} mt-1 block w-52`} aria-label={`${a.child_name}: interview slot`} disabled={!canEdit} value={interviewSlot} onChange={(e) => setInterviewSlot(e.target.value ? Number(e.target.value) : "")}>
          <option value="">No interview</option>{slotOptions("interview", interviewSlot)}</select>
      </td>
      <td className="text-[13px]">
        {a.docs.length === 0 && !canEdit && <span className="text-[var(--ct-faint)]">—</span>}
        {a.docs.map((d) => (
          <button key={d.id} type="button" className="ct-link block text-left" onClick={() => start(async () => { const r = await admissionDocLink(d.id); if (r.ok) window.open(r.url, "_blank"); })}>{d.kind}</button>
        ))}
        {canEdit && (
          <div className="mt-1 flex items-center gap-1">
            <select className={`${cellSel} !h-7 w-40 !text-[12px]`} aria-label={`${a.child_name}: document type`} value={docKind} onChange={(e) => setDocKind(e.target.value)}>
              {DOC_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
            <label className="ct-btn h-7 cursor-pointer px-2 text-[12px]">Upload
              <input type="file" className="sr-only" aria-label={`${a.child_name}: upload document`} accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => {
                const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
                start(async () => {
                  const s = await signAdmissionDoc(a.id, f.type, f.size);
                  if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
                  const put = await fetch(s.uploadUrl, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
                  if (!put.ok) { setMsg({ ok: false, text: "Upload failed." }); return; }
                  const r = await recordAdmissionDoc(a.id, docKind, s.key);
                  setMsg(r.ok ? { ok: true, text: "Uploaded." } : { ok: false, text: r.error });
                  router.refresh();
                });
              }} /></label>
          </div>
        )}
      </td>
      <td className="whitespace-nowrap text-right">
        {canEdit && <button type="button" className="ct-btn h-8 px-3" disabled={pending} onClick={() => start(async () => {
          const r = await saveApplicant(a.id, { score, scoreNote: note, fee, feeOn, feeRef, testSlot: testSlot === "" ? null : testSlot, interviewSlot: interviewSlot === "" ? null : interviewSlot });
          setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); if (r.ok) router.refresh();
        })}>Save</button>}
        <div className="mt-1"><SaveLine m={msg} className="!text-[12px]" /></div>
      </td>
    </tr>
  );
}

export function SelectionDesk({ canEdit, classId, seats, applicants, slots, merit }: { canEdit: boolean; classId: number; seats: SeatRow[]; applicants: Applicant[]; slots: SlotRow[]; merit: MeritRow[] }) {
  const router = useRouter();
  const cur = seats.find((s) => s.class_id === classId);
  const [seatVal, setSeatVal] = useState(cur?.seats == null ? "" : String(cur.seats));
  const [slot, setSlot] = useState({ kind: "test" as "test" | "interview", startsAt: "", venue: "", capacity: "30", forClass: true });
  const [msg, setMsg] = useState<Msg>(null);
  const [slotMsg, setSlotMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const taken = cur?.taken ?? 0;
  const limit = cur?.seats ?? null;
  const pct = limit ? Math.min(100, Math.round((taken / limit) * 100)) : 0;

  if (seats.length === 0) {
    return (
      <section className="ct-card px-5 py-12 text-center">
        <div className="text-[15px] font-semibold">No classes yet</div>
        <a href="/dashboard/settings/classes" className="ct-meta ct-link mt-1 inline-block">Add classes</a>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Class picker: tabs, with seats left beside each class that has a limit */}
      <div className="ct-tabs overflow-x-auto" role="tablist" aria-label="Class">
        {seats.map((s) => (
          <button key={s.class_id} type="button" role="tab" aria-selected={s.class_id === classId} onClick={() => router.push(`?class=${s.class_id}`)}
            className="ct-tab flex shrink-0 items-baseline gap-1.5">
            {s.class_name}
            {s.seats != null && <span className={`text-[12px] font-normal ${s.available ? "text-[var(--ct-muted)]" : "text-[var(--ct-warn)]"}`}>{s.available ? `${s.available} left` : "Full"}</span>}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <AdmCard icon="classes" title={`Seats in ${cur?.class_name ?? ""}`} className="flex flex-col lg:col-span-4">
          <div className="mt-4 flex items-baseline gap-2">
            <span className={`ct-fig text-[34px]${taken ? "" : " is-zero"}`}>{num(taken)}</span>
            <span className="ct-meta">{limit != null ? `of ${num(limit)} admitted` : "admitted no limit"}</span>
          </div>
          {limit != null && (
            <>
              <div className={`ct-track mt-4${taken >= limit ? " is-done" : ""}`}><i style={{ width: `${pct}%` }} /></div>
              <div className="ct-meta mt-2">{cur?.available ? `${num(cur.available)} left` : "Class is full Admit stops here"}</div>
            </>
          )}
          <div className="mt-auto flex items-end gap-2 pt-5">
            <div className="w-36"><TextField label="Seats this year" placeholder="No limit" inputMode="numeric" disabled={!canEdit} value={seatVal} onChange={setSeatVal} optional /></div>
            {canEdit && <button type="button" className="ct-btn" disabled={pending} onClick={() => start(async () => { const r = await setSeats(classId, seatVal); setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); router.refresh(); })}>Save</button>}
          </div>
          <SaveLine m={msg} className="mt-2" />
        </AdmCard>

        <AdmCard icon="exams" title="Merit list" className="lg:col-span-8"
          right={merit.length > 0 && <span className="ct-meta">Higher score first ties: sibling here, then earlier enquiry</span>}>
          {merit.length === 0 ? (
            <div className="py-8 text-center">
              <div className="text-[15px] font-semibold">No scores yet</div>
              <div className="ct-meta mt-1">Enter scores under Applicants to build the list.</div>
            </div>
          ) : (
            <table className="ct-table mt-2">
              <thead><tr><th className="w-14">Rank</th><th>Child</th><th className="text-right">Score</th><th>Sibling</th><th>Seat</th></tr></thead>
              <tbody>{merit.map((m) => (
                <tr key={m.enquiry_id}>
                  <td className="ct-code">{m.rank}</td>
                  <td className="font-medium">{m.child_name}</td>
                  <td className="text-right tabular-nums">{Number(m.score)}</td>
                  <td className="text-[var(--ct-text-2)]">{m.sibling ? "Yes" : ""}</td>
                  <td>{m.within_seats ? <span className="ct-status ct-ok">Within seats</span> : <span className="ct-status text-[var(--ct-muted)]">Waiting list</span>}</td>
                </tr>))}
              </tbody>
            </table>
          )}
        </AdmCard>
      </div>

      <AdmCard icon="students" title="Applicants" right={<span className="ct-meta">{num(applicants.length)}</span>}>
        {applicants.length === 0 ? (
          <div className="py-8 text-center">
            <div className="text-[15px] font-semibold">No applicants for {cur?.class_name}</div>
            <a href="/dashboard/admissions" className="ct-meta ct-link mt-1 inline-block">Go to enquiries</a>
          </div>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="ct-table min-w-[1000px]">
              <thead><tr><th>Child</th><th>Score</th><th>Application fee</th><th>Test / interview</th><th>Documents</th><th><span className="sr-only">Save</span></th></tr></thead>
              <tbody>{applicants.map((a) => <ApplicantRow key={a.id} a={a} slots={slots} canEdit={canEdit} />)}</tbody>
            </table>
          </div>
        )}
      </AdmCard>

      {canEdit && (
        <AdmCard icon="calendar" title="Add a test or interview slot">
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="w-44"><PickField label="Kind" value={slot.kind} onChange={(v) => setSlot({ ...slot, kind: v as "test" | "interview" })}
              options={[{ value: "test", label: "Entrance test" }, { value: "interview", label: "Interview" }]} /></div>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Date and time</span>
              <input required type="datetime-local" className="ct-input" value={slot.startsAt} onChange={(e) => setSlot({ ...slot, startsAt: e.target.value })} />
            </label>
            <div className="w-52"><TextField label="Venue" value={slot.venue} onChange={(v) => setSlot({ ...slot, venue: v })} optional /></div>
            <div className="w-24"><TextField label="Places" inputMode="numeric" value={slot.capacity} onChange={(v) => setSlot({ ...slot, capacity: v })} /></div>
            <div className="pb-2"><CheckboxInput label={`Only for ${cur?.class_name ?? ""}`} value={slot.forClass} onChange={(c) => setSlot({ ...slot, forClass: c })} /></div>
            <button type="button" className="ct-btn ct-btn-primary" disabled={pending} onClick={() => start(async () => { const r = await addSlot({ kind: slot.kind, classId: slot.forClass ? classId : null, startsAt: slot.startsAt, venue: slot.venue, capacity: slot.capacity }); setSlotMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>
              <Icon name="new" size={16} />Add slot
            </button>
          </div>
          <SaveLine m={slotMsg} className="mt-2" />
        </AdmCard>
      )}
    </div>
  );
}
