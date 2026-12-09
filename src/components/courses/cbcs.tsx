"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { CsvButton } from "@/components/courses/csv-button";
import {
  leaveWaitlist, signCreditCertificate, submitExternalCredit, withdrawExternalCredit, creditCertificateLink, moveWaitlist, removeWaitlist, promoteWaitlist,
  registerWithOverride, releaseUnpaid, recordExternalCreditFor, saveCbcsRules, saveAddDrop, saveCourseFee, offerOpenElective, savePrereqGrade, decideExternalCredit, abcExport, type AbcRow,
} from "@/app/dashboard/courses/cbcs-actions";

// CBCS registration depth (0470): the student's waiting lists and outside credits; the desk's waiting lists,
// overrides, rules, add/drop window, open electives and outside-credit approvals.
type Msg = { ok: boolean; text: string } | null;
function useAct() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, setMsg, pending, run, start };
}
const Note = ({ m }: { m: Msg }) => (m ? <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span> : null);
const dmy = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-1.5";
const PLATFORMS = ["SWAYAM", "NPTEL", "MOOC", "Other"];

// ---------- student ----------
export type MyWait = { id: number; programme_course_id: number; code: string; name: string; place: number | null; waiting: number; status: string; note: string | null };
export type MyExternal = { id: number; platform: string; course_name: string; provider: string | null; credits: number; grade: string | null; completed_on: string; status: string; note: string | null; has_file: boolean };
export type CreditSummary = { earned: number; external: number; total: number; cgpa: number | null } | null;

export function MyWaitlists({ waits }: { waits: MyWait[] }) {
  const { msg, pending, run } = useAct();
  if (!waits.length) return null;
  const label: Record<string, string> = { promoted: "Got a seat", left: "You left", removed: "Removed by the office", lapsed: "Could not be given" };
  return (
    <Card>
      <CardHeader title="My waiting lists" action={<Note m={msg} />} />
      <ul>{waits.map((w) => (
        <li key={w.id} className="flex flex-wrap items-center gap-3 border-b border-hair px-4 py-2 text-[13px] last:border-b-0">
          <span className="w-20 font-medium">{w.code}</span><span className="flex-1">{w.name}</span>
          {w.status === "waiting" ? <>
            <span className="tabular text-ink-700">{w.place} of {w.waiting}</span>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => leaveWaitlist(w.id))}>Leave</Button></>
            : <span className={w.status === "promoted" ? "text-up" : "text-ink-500"}>{label[w.status] ?? w.status}{w.note ? ` (${w.note})` : ""}</span>}
        </li>))}</ul>
    </Card>
  );
}

// registered outside courses not yet reported (0870): a report can be linked to one
export type ReportableOutside = { id: number; platform: string; course_name: string; provider: string | null; course_code: string | null; credits: number | null };
export function MyExternalCredits({ studentId, rows, summary, registered = [] }: { studentId: number; rows: MyExternal[]; summary: CreditSummary; registered?: ReportableOutside[] }) {
  const { msg, setMsg, pending, run, start } = useAct();
  const router = useRouter();
  const blank = { platform: "SWAYAM", courseName: "", provider: "", courseCode: "", credits: "", grade: "", completedOn: "" };
  const [f, setF] = useState(blank);
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState(false);
  const [regId, setRegId] = useState<number | null>(null);
  const pickReg = (id: number | null) => {
    setRegId(id); const g = registered.find((x) => x.id === id);
    if (g) setF((x) => ({ ...x, platform: g.platform, courseName: g.course_name, provider: g.provider ?? "", courseCode: g.course_code ?? "", credits: g.credits == null ? x.credits : String(Number(g.credits)) }));
  };
  return (
    <Card>
      <CardHeader title="Outside credits" action={<span className="flex items-center gap-3"><Note m={msg} />{!open && <Button size="sm" variant="subtle" onClick={() => setOpen(true)}>Add a course</Button>}</span>} />
      <CardBody className="space-y-3 text-[13px]">
        {summary && <p className="text-ink-700">Credits: <b className="tabular">{Number(summary.earned)}</b> here + <b className="tabular">{Number(summary.external)}</b> outside = <b className="tabular">{Number(summary.total)}</b></p>}
        {rows.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[32rem]"><thead className="text-left text-ink-500"><tr><th className={TH}>Course</th><th className={TH}>Platform</th><th className={`${TH} text-right`}>Credits</th><th className={TH}>Completed</th><th className={TH}>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="border-t border-hair"><td className={TD}>{r.course_name}{r.provider ? <span className="text-ink-500"> {r.provider}</span> : null}</td><td className={TD}>{r.platform}</td>
              <td className={`${TD} text-right tabular`}>{Number(r.credits)}</td><td className={TD}>{dmy(r.completed_on)}</td>
              <td className={`${TD} ${r.status === "approved" ? "text-up" : r.status === "rejected" ? "text-down" : ""}`}>{r.status === "pending" ? "With the office" : r.status === "approved" ? "Approved" : `Not approved${r.note ? `: ${r.note}` : ""}`}</td>
              <td className={`${TD} text-right`}>
                {r.has_file && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const x = await creditCertificateLink(r.id); if (x.ok) window.open(x.url, "_blank", "noopener"); else setMsg({ ok: false, text: x.error }); })}>Certificate</Button>}
                {r.status === "pending" && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => withdrawExternalCredit(r.id))}>Withdraw</Button>}</td></tr>))}</tbody></table></div>}
        {!rows.length && !open && <p className="text-ink-500">SWAYAM, NPTEL or other online courses you have finished.</p>}
        {open && (
          <div className="grid gap-2 sm:grid-cols-3">
            {registered.length > 0 && <label className="sm:col-span-3">Registered course<Select className="mt-1" value={regId ?? ""} onChange={(e) => pickReg(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Not one I registered</option>{registered.map((g) => <option key={g.id} value={g.id}>{g.course_name} ({g.platform})</option>)}</Select></label>}
            <label>Platform<Select className="mt-1" required value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</Select></label>
            <label className="sm:col-span-2">Course name<Input className="mt-1" required value={f.courseName} onChange={(e) => setF({ ...f, courseName: e.target.value })} /></label>
            <label>Offered by<Input className="mt-1" placeholder="For example IIT Madras" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></label>
            <label>Course code<Input className="mt-1" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} /></label>
            <label>Credits<Input className="mt-1" required inputMode="decimal" value={f.credits} onChange={(e) => setF({ ...f, credits: e.target.value })} /></label>
            <label>Grade<Input className="mt-1" value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })} /></label>
            <label>Completed on<Input className="mt-1" required type="date" value={f.completedOn} onChange={(e) => setF({ ...f, completedOn: e.target.value })} /></label>
            <label>Certificate (PDF, JPG or PNG)<input className="mt-1 block text-[12px]" required type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
            <div className="flex items-end gap-2 sm:col-span-3">
              <Button size="sm" disabled={pending || !file || !f.courseName.trim() || !f.credits || !f.completedOn} onClick={() => start(async () => {
                const s = await signCreditCertificate(studentId, file!.type, file!.size);
                if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
                const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file!.type } });
                if (!put.ok) { setMsg({ ok: false, text: "The upload failed. Try again." }); return; }
                const r = await submitExternalCredit(studentId, { ...f, fileKey: s.key, registrationId: regId });
                setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error });
                if (r.ok) { setF(blank); setFile(null); setRegId(null); setOpen(false); router.refresh(); }
              })}>{pending ? "Sending…" : "Send for approval"}</Button>
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </div>)}
      </CardBody>
    </Card>
  );
}

// ---------- desk: waiting lists and overrides ----------
export type BoardWait = { id: number; student_id: number; student_name: string; admission_no: string; programme: string; programme_course_id: number; code: string; name: string;
  place: number; seat_limit: number | null; used: number; shared_limit: number | null; joined_at: string };
export type OverrideRow = { id: number; student_name: string | null; admission_no: string | null; course: string | null; kind: string; label: string | null; reason: string; by_name: string | null; created_at: string };
export type PcOption = { id: number; label: string };
const KIND: Record<string, string> = { prerequisite: "Prerequisite", seat: "Over the seat limit", clash: "Timetable clash", window: "Outside the dates", credit: "Over the credit limit",
  waitlist_move: "Queue moved", waitlist_remove: "Removed from queue", waitlist_promote: "Registered from queue" };

// The courses for the override form, read only when the form is opened (it can be a long list).
async function loadCourseOptions(): Promise<PcOption[]> {
  const db = createClient();
  const { data } = await db.schema("acad" as never).from("programme_course" as never).select("id, semester_no, elective_group, programme_id, course:course_id(code, name)").order("programme_id").limit(2000);
  const pcs = (data ?? []) as unknown as { id: number; semester_no: number; elective_group: string | null; programme_id: number; course: { code: string; name: string } }[];
  const ids = [...new Set(pcs.map((p) => p.programme_id))];
  const code = new Map<number, string>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data: pr } = await db.from("programme" as never).select("id, code").in("id", ids.slice(i, i + 300));
    for (const p of (pr ?? []) as unknown as { id: number; code: string }[]) code.set(p.id, p.code);
  }
  return pcs.map((x) => ({ id: x.id, label: `${code.get(x.programme_id) ?? ""} sem ${x.semester_no}: ${x.course.code} ${x.course.name}${x.elective_group ? ` (${x.elective_group})` : ""}` }));
}

export function WaitlistDesk({ semesterId, rows, provisional }: { semesterId: number; rows: BoardWait[]; provisional: number }) {
  const { msg, setMsg, pending, run, start } = useAct();
  const [courses, setCourses] = useState<PcOption[] | null>(null);
  const [o, setO] = useState({ adm: "", pc: 0, reason: "", kinds: new Set<string>(["prerequisite"]) });
  const [log, setLog] = useState<OverrideRow[] | null>(null);
  const groups = [...new Set(rows.map((r) => r.programme_course_id))];
  const openForm = () => start(async () => { const c = await loadCourseOptions(); setCourses(c); setO((x) => ({ ...x, pc: c[0]?.id ?? 0 })); });
  const [logOpen, setLogOpen] = useState(false);
  // after any write the log is read again if it is open, else on its next opening
  const changed = () => { if (logOpen) loadLog(); else setLog(null); };
  const loadLog = () => {
    void (createClient().rpc("registration_override_log" as never, { p_semester: semesterId } as never) as unknown as Promise<{ data: OverrideRow[] | null; error: { message: string } | null }>)
      .then(({ data, error }) => { if (error) setMsg({ ok: false, text: "Couldn't load the overrides. Refresh the page." }); setLog(data ?? []); });
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={`Waiting lists (${rows.length})`} action={<span className="flex items-center gap-2"><Note m={msg} />{!courses && <Button size="sm" variant="subtle" disabled={pending} onClick={openForm}>Register with an override</Button>}</span>} />
        {courses && <div className="flex flex-wrap items-end gap-2 border-b border-hair bg-[#fafafa] px-4 py-3 text-[13px]">
          <label>Admission no.<Input required className="mt-1 h-8 w-36" value={o.adm} onChange={(e) => setO({ ...o, adm: e.target.value })} /></label>
          <label className="min-w-0 max-w-full">Course<Select required className="mt-1 h-8 w-72 max-w-full" value={o.pc} onChange={(e) => setO({ ...o, pc: Number(e.target.value) })}>{courses.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></label>
          <fieldset className="flex flex-wrap gap-3 pb-1.5"><legend className="sr-only">Rules to set aside</legend>{["prerequisite", "seat", "clash", "credit"].map((k) => (
            <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={o.kinds.has(k)} onChange={(e) => setO((p) => { const n = new Set(p.kinds); if (e.target.checked) n.add(k); else n.delete(k); return { ...p, kinds: n }; })} />{KIND[k]}</label>))}</fieldset>
          <label className="flex-1">Reason<Input required className="mt-1 h-8 min-w-48" value={o.reason} onChange={(e) => setO({ ...o, reason: e.target.value })} /></label>
          <Button size="sm" disabled={pending || !o.adm.trim() || o.reason.trim().length < 3 || !o.pc} onClick={() => run(() => registerWithOverride(semesterId, o.adm, o.pc, o.reason, [...o.kinds]), () => { setO({ ...o, adm: "", reason: "" }); changed(); })}>Register</Button>
          <Button size="sm" variant="ghost" onClick={() => setCourses(null)}>Close</Button>
        </div>}
        {rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Nobody is waiting.</p> : groups.map((g) => {
          const list = rows.filter((r) => r.programme_course_id === g); const h = list[0];
          return (
            <div key={g} className="border-b border-hair last:border-b-0">
              <p className="flex flex-wrap justify-between gap-x-3 px-4 pb-1 pt-2.5 text-[13px]"><span className="font-medium text-ink-900">{h.code} {h.name} <span className="font-normal text-ink-500">{h.programme}</span></span>
                <span className="tabular text-ink-500">{h.used}{h.seat_limit != null ? ` / ${h.seat_limit}` : ""} seats{h.shared_limit != null ? `, shared ${h.shared_limit}` : ""}</span></p>
              <ul>{list.map((r) => <WaitRow key={r.id} r={r} onDone={changed} />)}</ul>
            </div>);
        })}
      </Card>
      {provisional > 0 && <Card>
        <CardBody className="flex flex-wrap items-center gap-3 text-[13px]">
          <p className="flex-1 text-ink-700"><b className="tabular">{provisional}</b> seat{provisional === 1 ? "" : "s"} waiting for payment. Releasing cancels bills past due with nothing paid, and the waiting list moves.</p>
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => releaseUnpaid(semesterId))}>Release unpaid seats</Button>
        </CardBody>
      </Card>}
      <details className="rounded-md border border-hair bg-surface" onToggle={(e) => { const open = (e.currentTarget as HTMLDetailsElement).open; setLogOpen(open); if (open && !log) loadLog(); }}>
        <summary className="cursor-pointer px-4 py-2.5 text-[14px] font-semibold text-ink-900">Overrides this semester{log ? ` (${log.length})` : ""}</summary>
        {!log ? <p className="px-4 pb-3 text-[13px] text-ink-500">Loading…</p> : log.length === 0 ? <p className="px-4 pb-3 text-[13px] text-ink-500">None yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[40rem] text-[13px]"><thead className="text-left text-ink-500"><tr><th className={TH}>When</th><th className={TH}>Student</th><th className={TH}>Course</th><th className={TH}>What</th><th className={TH}>Reason</th><th className={TH}>By</th></tr></thead>
            <tbody>{log.map((l) => (
              <tr key={l.id} className="border-t border-hair"><td className={TD}>{dmy(l.created_at)}</td><td className={TD}>{l.student_name ?? ""} <span className="text-ink-500">{l.admission_no ?? ""}</span></td><td className={TD}>{l.course ?? ""}</td>
                <td className={TD}>{KIND[l.kind] ?? l.kind}{l.label ? <span className="text-ink-500"> {l.label}</span> : null}</td><td className={TD}>{l.reason}</td><td className={TD}>{l.by_name ?? ""}</td></tr>))}</tbody></table></div>)}
      </details>
    </div>
  );
}

function WaitRow({ r, onDone }: { r: BoardWait; onDone: () => void }) {
  const { msg, pending, run } = useAct();
  const [mode, setMode] = useState<null | "move" | "promote" | "remove">(null);
  const [reason, setReason] = useState("");
  const [place, setPlace] = useState(String(r.place));
  const close = () => { setMode(null); setReason(""); };
  const doneOk = () => { close(); onDone(); };
  return (
    <li className="flex flex-wrap items-center gap-2 border-t border-hair px-4 py-1.5 text-[13px]">
      <span className="w-6 tabular text-ink-500">{r.place}</span><span className="min-w-40 flex-1"><span className="text-ink-900">{r.student_name}</span> <span className="text-ink-500">{r.admission_no} since {dmy(r.joined_at)}</span></span>
      {mode ? <span className="inline-flex flex-wrap items-center gap-1">
        {mode === "move" && <Input className="h-8 w-14 text-[12px]" aria-label={`New place for ${r.student_name}`} inputMode="numeric" value={place} onChange={(e) => setPlace(e.target.value)} />}
        <label className="text-[12px] text-ink-700">Reason<Input required autoFocus className="h-8 w-48 text-[12px]" aria-label={`Reason for ${r.student_name}`} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <Button size="sm" disabled={pending || reason.trim().length < 3 || (mode === "move" && !(Number(place) >= 1))}
          onClick={() => run(() => (mode === "move" ? moveWaitlist(r.id, Number(place), reason) : mode === "promote" ? promoteWaitlist(r.id, reason) : removeWaitlist(r.id, reason)), doneOk)}>
          {mode === "move" ? "Move" : mode === "promote" ? "Register" : "Remove"}</Button>
        <Button size="sm" variant="ghost" onClick={close}>Cancel</Button></span>
        : <span className="inline-flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setMode("promote")}>Register now</Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("move")}>Move</Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("remove")}>Remove</Button></span>}
      <Note m={msg} />
    </li>
  );
}

// ---------- desk: rules ----------
export type CbcsSettings = { clash_mode: "off" | "warn" | "block"; pay_to_confirm: boolean; fee_per_credit: number | null; pay_days: number; oe_other_dept: boolean; can_edit: boolean };
export type WindowChange = { field: string; old_value: string | null; new_value: string | null; reason: string | null; changed_by: string; changed_at: string };
export type FeeRow = { id: number; label: string; fee: number | null; credits: number };
export type OpenRow = { programme_course_id: number; course_id: number; code: string; name: string; department: string | null; programme: string; semester_no: number; elective_group: string; seat_limit: number | null; used: number; waiting: number };
export type PrereqRow = { course_id: number; needs_course_id: number; course: string; needs: string; kind: string; min_point: number | null };

export function CbcsRules({ semesterId, settings, window: win, history, fees, open, courses, programmes, prereqs }: { semesterId: number; settings: CbcsSettings; window: { opens: string | null; closes: string | null; regCloses: string | null };
  history: WindowChange[]; fees: FeeRow[]; open: OpenRow[]; courses: { id: number; label: string }[]; programmes: { id: number; label: string }[]; prereqs: PrereqRow[] }) {
  const { msg, pending, run } = useAct();
  const [s, setS] = useState({ clash: settings.clash_mode, pay: settings.pay_to_confirm, perCredit: settings.fee_per_credit == null ? "" : String(Number(settings.fee_per_credit)), payDays: String(settings.pay_days), oeOtherDept: settings.oe_other_dept });
  const [w, setW] = useState({ opens: win.opens ?? "", closes: win.closes ?? "", reason: "" });
  const [oe, setOe] = useState({ course: courses[0]?.id ?? 0, progs: new Set<number>(), sem: "1", group: "Open elective", seats: "" });
  const [offering, setOffering] = useState(false);
  const edit = settings.can_edit;
  return (
    <>
      {msg && <Note m={msg} />}
      <Card>
        <CardHeader title="Add and drop" action={win.regCloses ? <span className="text-[13px] text-ink-500">Registration closes {dmy(win.regCloses)}</span> : undefined} />
        <CardBody className="space-y-2 text-[13px]">
          <div className="flex flex-wrap items-end gap-2">
            <label>Opens<Input className="mt-1 h-8" type="date" disabled={!edit} value={w.opens} onChange={(e) => setW({ ...w, opens: e.target.value })} /></label>
            <label>Closes<Input className="mt-1 h-8" type="date" disabled={!edit} value={w.closes} onChange={(e) => setW({ ...w, closes: e.target.value })} /></label>
            <label className="flex-1">Reason for the change<Input className="mt-1 h-8 min-w-48" disabled={!edit} value={w.reason} onChange={(e) => setW({ ...w, reason: e.target.value })} /></label>
            {edit && <Button size="sm" disabled={pending} onClick={() => run(() => saveAddDrop(semesterId, w.opens, w.closes, w.reason))}>Save dates</Button>}
          </div>
          {history.length > 0 && <details><summary className="cursor-pointer text-[#2a5ee0]">Changes ({history.length})</summary>
            <div className="overflow-x-auto"><table className="w-full min-w-[32rem]"><thead className="text-left text-ink-500"><tr><th className={TH}>When</th><th className={TH}>Date</th><th className={TH}>From</th><th className={TH}>To</th><th className={TH}>Reason</th><th className={TH}>By</th></tr></thead>
              <tbody>{history.map((h, i) => <tr key={i} className="border-t border-hair"><td className={TD}>{dmy(h.changed_at)}</td><td className={TD}>{h.field}</td><td className={TD}>{dmy(h.old_value) || "none"}</td><td className={TD}>{dmy(h.new_value) || "none"}</td><td className={TD}>{h.reason ?? ""}</td><td className={TD}>{h.changed_by}</td></tr>)}</tbody></table></div></details>}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Registration rules" />
        <CardBody className="grid gap-3 text-[13px] sm:grid-cols-2">
          <label>Timetable clashes<Select className="mt-1" disabled={!edit} value={s.clash} onChange={(e) => setS({ ...s, clash: e.target.value as typeof s.clash })}>
            <option value="off">Not checked</option><option value="warn">Warn the student</option><option value="block">Block (the office may override)</option></Select></label>
          <label className="flex items-center gap-2 sm:pt-5"><input type="checkbox" disabled={!edit} checked={s.oeOtherDept} onChange={(e) => setS({ ...s, oeOtherDept: e.target.checked })} />Open electives only from another department</label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!edit} checked={s.pay} onChange={(e) => setS({ ...s, pay: e.target.checked })} />Pay to confirm: an elective stays provisional until its fee is paid</label>
          <div className="flex gap-2">
            <label>Fee per credit (Rs)<Input className="mt-1 w-28" disabled={!edit} inputMode="decimal" value={s.perCredit} onChange={(e) => setS({ ...s, perCredit: e.target.value })} /></label>
            <label>Days to pay<Input className="mt-1 w-20" disabled={!edit} inputMode="numeric" value={s.payDays} onChange={(e) => setS({ ...s, payDays: e.target.value })} /></label>
          </div>
          {edit && <div><Button size="sm" disabled={pending} onClick={() => run(() => saveCbcsRules(s))}>Save rules</Button></div>}
        </CardBody>
      </Card>
      {s.pay && fees.length > 0 && <Card>
        <CardHeader title="Fee per elective" />
        <ul>{fees.map((f) => <FeeLine key={f.id} f={f} perCredit={Number(s.perCredit) || null} edit={edit} />)}</ul>
      </Card>}
      <Card>
        <CardHeader title="Open electives" action={edit && !offering ? <Button size="sm" variant="subtle" onClick={() => setOffering(true)}>Offer a course</Button> : undefined} />
        <CardBody className="space-y-2 p-0 text-[13px]">
          {edit && offering && <div className="flex flex-wrap items-end gap-2 border-b border-hair px-4 py-3">
            <label>Course<Select required className="mt-1 h-8 w-64 max-w-full" value={oe.course} onChange={(e) => setOe({ ...oe, course: Number(e.target.value) })}>{courses.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></label>
            <label>Semester<Input required className="mt-1 h-8 w-16" inputMode="numeric" value={oe.sem} onChange={(e) => setOe({ ...oe, sem: e.target.value })} /></label>
            <label>Choice group<Input required className="mt-1 h-8 w-40" value={oe.group} onChange={(e) => setOe({ ...oe, group: e.target.value })} /></label>
            <label>Seats each<Input className="mt-1 h-8 w-24" inputMode="numeric" placeholder="No limit" value={oe.seats} onChange={(e) => setOe({ ...oe, seats: e.target.value })} /></label>
            <fieldset className="flex w-full flex-wrap gap-3"><legend className="mb-1 text-ink-500">Offer in</legend>{programmes.map((p) => (
              <label key={p.id} className="flex items-center gap-1"><input type="checkbox" checked={oe.progs.has(p.id)} onChange={(e) => setOe((x) => { const n = new Set(x.progs); if (e.target.checked) n.add(p.id); else n.delete(p.id); return { ...x, progs: n }; })} />{p.label}</label>))}</fieldset>
            <Button size="sm" disabled={pending || !oe.course || oe.progs.size === 0 || !(Number(oe.sem) >= 1)} onClick={() => run(() => offerOpenElective(oe.course, [...oe.progs], Number(oe.sem), oe.group, oe.seats))}>Offer</Button>
            <Button size="sm" variant="ghost" onClick={() => setOffering(false)}>Close</Button>
          </div>}
          {open.length > 0 ? <div className="overflow-x-auto"><table className="w-full min-w-[40rem]"><thead className="text-left text-ink-500"><tr><th className={TH}>Course</th><th className={TH}>Department</th><th className={TH}>Programme</th><th className={TH}>Sem</th><th className={TH}>Group</th><th className={`${TH} text-right`}>Seats</th><th className={`${TH} text-right`}>Waiting</th></tr></thead>
            <tbody>{open.map((r) => <tr key={r.programme_course_id} className="border-t border-hair"><td className={TD}>{r.code} {r.name}</td><td className={TD}>{r.department ?? ""}</td><td className={TD}>{r.programme}</td><td className={TD}>{r.semester_no}</td><td className={TD}>{r.elective_group}</td>
              <td className={`${TD} text-right tabular`}>{r.used}{r.seat_limit != null ? ` / ${r.seat_limit}` : ""}</td><td className={`${TD} text-right tabular`}>{r.waiting || ""}</td></tr>)}</tbody></table></div>
            : <p className="px-4 py-3 text-ink-500">None offered.</p>}
        </CardBody>
      </Card>
      {prereqs.length > 0 && <Card>
        <CardHeader title="Prerequisite minimum grades" />
        <ul>{prereqs.map((p) => <PrereqLine key={`${p.course_id}-${p.needs_course_id}`} p={p} edit={edit} />)}</ul>
      </Card>}
    </>
  );
}
function FeeLine({ f, perCredit, edit }: { f: FeeRow; perCredit: number | null; edit: boolean }) {
  const { msg, pending, run } = useAct();
  const [v, setV] = useState(f.fee == null ? "" : String(Number(f.fee)));
  return (
    <li className="flex flex-wrap items-center gap-2 border-t border-hair px-4 py-1.5 text-[13px] first:border-t-0">
      <span className="flex-1">{f.label}</span>
      <span className="text-ink-500">{perCredit != null ? `By credits: Rs ${perCredit * Number(f.credits)}` : "No fee per credit"}</span>
      <Input className="h-8 w-24 text-[12px]" aria-label={`Fee for ${f.label}`} placeholder="Own fee" disabled={!edit} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} />
      {edit && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => saveCourseFee(f.id, v))}>Save</Button>}
      <Note m={msg} />
    </li>
  );
}
function PrereqLine({ p, edit }: { p: PrereqRow; edit: boolean }) {
  const { msg, pending, run } = useAct();
  const [v, setV] = useState(p.min_point == null ? "" : String(Number(p.min_point)));
  return (
    <li className="flex flex-wrap items-center gap-2 border-t border-hair px-4 py-1.5 text-[13px] first:border-t-0">
      <span className="flex-1">{p.course} needs {p.needs} {p.kind === "taken" ? "(taken earlier or alongside)" : "(passed)"}</span>
      {p.kind === "passed" && <><Input className="h-8 w-20 text-[12px]" aria-label={`Minimum grade point for ${p.needs}`} placeholder="Any pass" disabled={!edit} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} />
        {edit && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => savePrereqGrade(p.course_id, p.needs_course_id, v))}>Save</Button>}</>}
      <Note m={msg} />
    </li>
  );
}

// ---------- desk: outside credits ----------
export type DeskExternal = { id: number; student_id: number; student_name: string; admission_no: string; platform: string; course_name: string; provider: string | null; course_code: string | null;
  credits: number; grade: string | null; completed_on: string; has_file: boolean; status: string; note: string | null; created_at: string };
const ABC_HEADERS = ["APAAR_ID", "ADMISSION_NO", "UNIVERSITY_REG_NO", "STUDENT_NAME", "PROGRAMME", "COURSE_CODE", "COURSE_NAME", "CREDITS", "GRADE", "GRADE_POINT", "DATE_EARNED", "SOURCE"];

export function ExternalCreditDesk({ rows }: { rows: DeskExternal[] }) {
  const { msg, setMsg, pending, run, start } = useAct();
  const router = useRouter();
  const [dates, setDates] = useState(() => { const t = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); return { from: `${t.slice(0, 4)}-01-01`, to: t }; });
  const [abc, setAbc] = useState<AbcRow[] | null>(null);
  const blank = { adm: "", platform: "SWAYAM", courseName: "", provider: "", courseCode: "", credits: "", grade: "", completedOn: "" };
  const [f, setF] = useState(blank);
  const [recording, setRecording] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [errs, setErrs] = useState<Record<number, string>>({});
  // Approve the ticked ones straight through the database (it checks the right again for each), then refresh once.
  const approveSelected = () => start(async () => {
    const db = createClient(); const failed: Record<number, string> = {}; let done = 0;
    for (const id of sel) {
      const { error } = await db.rpc("decide_external_credit" as never, { p_id: id, p_approve: true, p_note: null } as never);
      if (error) failed[id] = error.code === "P0001" ? error.message : "Couldn't approve. Try again."; else done++;
    }
    setErrs(failed); setSel(new Set(Object.keys(failed).map(Number)));
    setMsg({ ok: !Object.keys(failed).length, text: `${done} approved${Object.keys(failed).length ? `; ${Object.keys(failed).length} not (reason on each)` : ""}.` });
    router.refresh();
  });
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={`Waiting for approval (${rows.length})`} action={<span className="flex items-center gap-2"><Note m={msg} />
          {sel.size > 0 && <Button size="sm" disabled={pending} onClick={approveSelected}>Approve {sel.size}</Button>}
          {!recording && <Button size="sm" variant="subtle" onClick={() => setRecording(true)}>Record a course</Button>}</span>} />
        {recording && <div className="flex flex-wrap items-end gap-2 border-b border-hair px-4 py-3 text-[13px]">
          <label>Admission no.<Input required className="mt-1 h-8 w-32" value={f.adm} onChange={(e) => setF({ ...f, adm: e.target.value })} /></label>
          <label>Platform<Select className="mt-1 h-8" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</Select></label>
          <label>Course name<Input required className="mt-1 h-8 w-56" value={f.courseName} onChange={(e) => setF({ ...f, courseName: e.target.value })} /></label>
          <label>Offered by<Input className="mt-1 h-8 w-36" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></label>
          <label>Code<Input className="mt-1 h-8 w-28" value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} /></label>
          <label>Credits<Input required className="mt-1 h-8 w-16" inputMode="decimal" value={f.credits} onChange={(e) => setF({ ...f, credits: e.target.value })} /></label>
          <label>Grade<Input className="mt-1 h-8 w-16" value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })} /></label>
          <label>Completed on<Input required className="mt-1 h-8" type="date" value={f.completedOn} onChange={(e) => setF({ ...f, completedOn: e.target.value })} /></label>
          <Button size="sm" disabled={pending || !f.adm.trim() || !f.courseName.trim() || !f.credits || !f.completedOn} onClick={() => run(() => recordExternalCreditFor(f.adm, { ...f, fileKey: null }), () => setF(blank))}>Record</Button>
          <Button size="sm" variant="ghost" onClick={() => { setF(blank); setRecording(false); }}>Close</Button>
        </div>}
        {rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Nothing waiting.</p> : <ul>
          {rows.length > 1 && <li className="flex items-center gap-2 border-b border-hair px-4 py-1.5 text-[12px] text-ink-500">
            <input type="checkbox" aria-label="Select all outside credits" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />Select</li>}
          {rows.map((r) => <ExternalLine key={r.id} r={r} on={sel.has(r.id)} error={errs[r.id]} flip={() => setSel((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />)}</ul>}
      </Card>
      <Card>
        <CardHeader title="Academic Bank of Credits list" />
        <CardBody className="space-y-2 text-[13px]">
          <p className="text-[#7A4A00]">Check the columns against the current NAD template before you upload.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label>From<Input className="mt-1 h-8" type="date" value={dates.from} onChange={(e) => setDates({ ...dates, from: e.target.value })} /></label>
            <label>To<Input className="mt-1 h-8" type="date" value={dates.to} onChange={(e) => setDates({ ...dates, to: e.target.value })} /></label>
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => start(async () => { const r = await abcExport(dates.from, dates.to); if (r.ok) setAbc(r.rows); else setMsg({ ok: false, text: r.error }); })}>Build the list</Button>
            {abc && <span className="text-ink-700">{abc.length} line{abc.length === 1 ? "" : "s"}{abc.filter((a) => !a.apaar_id).length ? `, ${abc.filter((a) => !a.apaar_id).length} without an APAAR ID` : ""}</span>}
            {abc && abc.length > 0 && <CsvButton filename={`ABC credits ${dates.from} to ${dates.to}.csv`} headers={ABC_HEADERS}
              rows={abc.map((a) => [a.apaar_id, a.admission_no, a.university_reg_no, a.student_name, a.programme, a.course_code, a.course_name, Number(a.credits), a.grade, a.grade_point == null ? null : Number(a.grade_point), dmy(a.earned_on), a.source])} />}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
function ExternalLine({ r, on, error, flip }: { r: DeskExternal; on: boolean; error?: string; flip: () => void }) {
  const { msg, setMsg, pending, run, start } = useAct();
  const [note, setNote] = useState("");
  const [rejecting, setRejecting] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-hair px-4 py-2 text-[13px] last:border-b-0">
      <input type="checkbox" aria-label={`Select ${r.student_name}, ${r.course_name}`} checked={on} onChange={flip} />
      <span className="min-w-56 flex-1"><span className="font-medium text-ink-900">{r.student_name}</span> <span className="text-ink-500">{r.admission_no}</span> {r.course_name}
        <span className="block text-[12px] text-ink-500">{r.platform}{r.provider ? `, ${r.provider}` : ""}{r.course_code ? `, ${r.course_code}` : ""} <span className="tabular">{Number(r.credits)}</span> cr{r.grade ? `, grade ${r.grade}` : ""} {dmy(r.completed_on)}</span>
        {error && <span role="alert" className="block text-[12px] font-medium text-down">{error}</span>}</span>
      {r.has_file && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const x = await creditCertificateLink(r.id); if (x.ok) window.open(x.url, "_blank", "noopener"); else setMsg({ ok: false, text: x.error }); })}>Certificate</Button>}
      {rejecting ? <span className="inline-flex items-center gap-1">
        <label className="text-[12px] text-ink-700">Reason<Input required autoFocus className="h-8 w-48 text-[12px]" aria-label={`Reason for ${r.student_name}`} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <Button size="sm" disabled={pending || note.trim().length < 3} onClick={() => run(() => decideExternalCredit(r.id, false, note))}>Not approve</Button>
        <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Cancel</Button></span>
        : <span className="inline-flex gap-1">
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => decideExternalCredit(r.id, true, note))}>Approve</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setRejecting(true)}>Not approve</Button></span>}
      <Note m={msg} />
    </li>
  );
}
