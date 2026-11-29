"use client";
import { logDownload } from "@/lib/access-log-client";
import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { openRegistration, registerForSemester, setHold, approveSlips } from "@/app/dashboard/courses/semester-actions";
import { setElectiveMode, allotElectives, confirmAllotment, waivePrerequisites, type Unallotted } from "@/app/dashboard/courses/options-actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const dmy = (d: string | null) => (d ? (d.length <= 10 ? new Date(`${d}T00:00:00+05:30`) : new Date(d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
export type MyReg = { status: "open" | "held" | "registered" | "approved"; holds: string[]; late: boolean; late_fine: number | null; fine_charged?: boolean; registered_at: string | null; approved_at: string | null; semester_no: number;
  opens: string | null; closes: string | null; late_until: string | null; fine: number | null; add_drop_until: string | null; blockers: string[] | null; approved_by: string | null };

// The student's semester registration: what blocks it, register, then approval; the slip to print.
export function MySemesterRegistration({ semesterId, studentId, reg, onSlip, name }: { semesterId: number; studentId: number; reg: MyReg; onSlip?: boolean; name?: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const blockers = reg.blockers ?? [];
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
  const late = reg.closes && today > reg.closes;
  const tone = reg.status === "approved" ? "border-up" : reg.status === "registered" ? "border-[#0F6CBD]" : "border-[#B86E00]";
  return (
    <Card className={`border-l-4 ${tone}`}><CardBody className="space-y-2 text-[13px]">
      <p className="text-[14px] font-semibold text-ink-900">{name ? `${name}: ` : ""}Semester {reg.semester_no} registration: {reg.status === "approved" ? "approved" : reg.status === "registered" ? "registered, waiting for approval" : reg.status === "held" ? "on hold" : "not registered yet"}</p>
      {(reg.status === "open" || reg.status === "held") && <>
        <p className="text-ink-700">{reg.opens && today < reg.opens ? `Opens ${dmy(reg.opens)}. ` : ""}{reg.closes ? `Register by ${dmy(reg.closes)}` : ""}{reg.late_until ? `; late until ${dmy(reg.late_until)}${reg.fine ? ` (a late fee of Rs ${Number(reg.fine)} is billed in Fees)` : ""}` : ""}.</p>
        {blockers.length > 0 && <div className="rounded-sm bg-[#FFF4CE] px-3 py-2 text-[#7A4A00]"><p className="font-medium">Before you can register:</p><ul className="ml-4 list-disc">{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul></div>}
        <Button disabled={pending || blockers.length > 0} onClick={() => start(async () => {
          const r = await registerForSemester(studentId, semesterId);
          setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh();
        })}>Register for semester {reg.semester_no}{late && reg.fine ? ` (late fee Rs ${Number(reg.fine)})` : ""}</Button>
      </>}
      {reg.status === "registered" && <p className="text-ink-700">Registered {dmy(reg.registered_at)}{reg.late ? ` (late${reg.late_fine ? `; a late fee of Rs ${Number(reg.late_fine)} ${reg.fine_charged ? "is billed in Fees" : "applies"}` : ""})` : ""}. Choose your electives below{reg.add_drop_until ? ` by ${dmy(reg.add_drop_until)}` : ""}; your class teacher or Head of Department then approves the whole slip.</p>}
      {reg.status === "approved" && <p className="text-ink-700">Approved {dmy(reg.approved_at)}{reg.approved_by ? ` by ${reg.approved_by}` : ""}. To change a course now, ask the office.</p>}
      {(reg.status === "registered" || reg.status === "approved") && !onSlip && !name && <a href="?slip=1" className="inline-block text-[#0F6CBD] hover:underline">Registration slip (print or save as PDF)</a>}
      <Note m={msg} />
    </CardBody></Card>
  );
}

export type BoardRow = { student_id: number; student_name: string; admission_no: string; roll_no: number | null; section_id: number; section: string; status: string; holds: string[]; office_hold: string | null;
  late: boolean; credits: number; courses: number; groups_open: number; registered_at: string | null; approved_at: string | null; late_fine: number | null; min_credits?: number | null; prereq_missing?: string | null };
export type SectionCount = { section_id: number; section: string; total: number; open: number; held: number; registered: number; approved: number };
const STATUS: Record<string, [string, string]> = { open: ["Not registered", "text-ink-700"], held: ["On hold", "text-[#7A4A00]"], registered: ["Waiting for approval", "text-[#0F6CBD]"], approved: ["Approved", "text-up"] };

// The staff desk: open registration (office and examinations), the board, approvals, holds.
export function RegistrationDesk({ semesterId, sections, runs, semester, summer = false, override = false, electiveMode = "choose", allottedAt = null }: { semesterId: number; sections: SectionCount[]; runs: boolean; summer?: boolean;
  override?: boolean; electiveMode?: "choose" | "preference"; allottedAt?: string | null;
  semester: { registration_opens: string | null; registration_closes: string | null; late_until: string | null; late_fine: number | null } }) {
  const [f, setF] = useState({ opens: semester.registration_opens ?? "", closes: semester.registration_closes ?? "", late: semester.late_until ?? "", fine: semester.late_fine != null ? String(Number(semester.late_fine)) : "" });
  const [picked, setSec] = useState<number>(sections[0]?.section_id ?? 0);
  // the chosen section, or the first one (the list arrives after registration is opened)
  const sec = sections.some((x) => x.section_id === picked) ? picked : sections[0]?.section_id ?? 0;
  const [rows, setRows] = useState<BoardRow[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!sec) return;
    let stale = false;
    void (createClient().rpc("semester_registration_board" as never, { p_semester: semesterId, p_section: sec, p_status: null } as never) as unknown as Promise<{ data: BoardRow[] | null; error: { message: string } | null }>)
      .then(({ data, error }) => { if (stale) return; setLoadErr(error ? `Could not load the list: ${error.message.slice(0, 160)}` : null); setRows(data ?? []); });
    return () => { stale = true; };
  }, [semesterId, sec, tick]);
  const [show, setShow] = useState("all");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [hold, setHoldText] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const done = (r: { ok: boolean; message?: string; error?: string }) => { setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "" }); setSel(new Set()); setTick((n) => n + 1); if (r.ok) router.refresh(); };
  const inSec = rows;
  const approvable = (r: BoardRow) => r.status === "registered" && !r.office_hold && r.groups_open === 0 && !(r.min_credits != null && Number(r.credits) < Number(r.min_credits)) && (override || !r.prereq_missing);
  const shown = inSec.filter((r) => show === "all" || r.status === show || (show === "choose" && r.status === "registered" && r.groups_open > 0));
  const count = (s: string) => inSec.filter((r) => r.status === s).length;
  const csv = () => {
    const esc = (v: unknown) => { let x = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const lines = [["Student", "Admission no", "Roll", "Section", "Status", "Holds", "Credits", "Courses", "Choices still open", "Late", "Registered", "Approved"].join(","),
      ...shown.map((r) => [r.student_name, r.admission_no, r.roll_no, r.section, STATUS[r.status]?.[0], [r.office_hold ? `Office: ${r.office_hold}` : "", ...r.holds].filter(Boolean).join("; "), Number(r.credits), r.courses, r.groups_open, r.late ? `yes${r.late_fine ? ` (Rs ${Number(r.late_fine)})` : ""}` : "",
        r.registered_at ? new Date(r.registered_at).toLocaleDateString("en-IN") : "", r.approved_at ? new Date(r.approved_at).toLocaleDateString("en-IN") : ""].map(esc).join(","))];
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "semester-registration.csv"; a.click(); URL.revokeObjectURL(a.href);
    logDownload("CSV", "semester-registration.csv", { rows: shown.length });
  };
  return (
    <div className="space-y-4 text-[13px]">
      <Note m={msg} />
      {loadErr && <p role="alert" className="text-[13px] font-medium text-down">{loadErr}</p>}
      {summer && <p className="rounded-sm border border-hair bg-panel px-3 py-2">This is a summer semester: students are registered course by course (Electives and approvals), not through semester registration.</p>}
      {runs && !summer && <Card><CardHeader title={sections.length ? "Registration dates" : "Open semester registration"} /><CardBody className="space-y-2">
        <div className="grid gap-3 sm:grid-cols-4">
          <label>Opens<Input type="date" className="mt-1" aria-label="Registration opens" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></label>
          <label>Closes<Input type="date" className="mt-1" aria-label="Registration closes" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></label>
          <label>Late until (optional)<Input type="date" className="mt-1" aria-label="Late registration until" value={f.late} onChange={(e) => setF({ ...f, late: e.target.value })} /></label>
          <label>Late fee (Rs)<Input className="mt-1" inputMode="decimal" aria-label="Late fee" value={f.fine} onChange={(e) => setF({ ...f, fine: e.target.value })} /></label>
        </div>
        <p className="text-[12px] text-ink-500">Opening adds every student of a programme to the list (running it again adds new students and keeps what is done). Students cannot register while fees are overdue (unless an extension is given), a library book is overdue or you hold them. Course choices stay open until the add/drop date.</p>
        <Button size="sm" disabled={pending || !f.closes || (f.fine.trim() !== "" && !(Number(f.fine) >= 0))} onClick={() => start(async () => done(await openRegistration(semesterId, f.opens || null, f.closes, f.late || null, f.fine ? Number(f.fine) : null)))}>{sections.length ? "Save the dates and add new students" : "Open registration"}</Button>
      </CardBody></Card>}
      {runs && !summer && <ElectiveAllotment semesterId={semesterId} mode={electiveMode} allottedAt={allottedAt} onDone={done} />}
      {!runs && sections.length === 0 && <p className="text-ink-500">Semester registration has not opened, or none of your sections is on it.</p>}
      {sections.length > 0 && <>
        <div className="flex flex-wrap items-center gap-2">
          <Select className="h-8 w-64" aria-label="Section" value={String(sec)} onChange={(e) => { setSec(Number(e.target.value)); setSel(new Set()); }}>
            {sections.map((x) => <option key={x.section_id} value={x.section_id}>{x.section}: {x.approved}/{x.total} approved{x.registered ? `, ${x.registered} waiting` : ""}{x.open + x.held ? `, ${x.open + x.held} not registered` : ""}</option>)}</Select>
          {[["all", `All (${inSec.length})`], ["open", `Not registered (${count("open")})`], ["held", `On hold (${count("held")})`], ["registered", `Waiting for approval (${count("registered")})`], ["choose", "Electives not chosen"], ["approved", `Approved (${count("approved")})`]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setShow(k); setSel(new Set()); }} className={`rounded-sm border px-2.5 py-1 ${show === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l}</button>))}
          <span className="ml-auto flex gap-2">
            <Button size="sm" disabled={pending || !sel.size} onClick={() => start(async () => done(await approveSlips(semesterId, [...sel])))}>Approve {sel.size || ""} selected</Button>
            <Button size="sm" variant="ghost" onClick={csv}>Download as a spreadsheet</Button></span>
        </div>
        <Card><CardBody className="overflow-x-auto p-0">
          <table className="w-full min-w-[48rem]"><thead><tr className="text-left text-[12px] text-ink-500">
            <th className="px-3 py-2 font-normal"><input type="checkbox" aria-label="Select all waiting for approval" checked={shown.slice(0, 600).some((r) => approvable(r)) && shown.slice(0, 600).filter((r) => approvable(r)).every((r) => sel.has(r.student_id))}
              onChange={(e) => setSel(e.target.checked ? new Set(shown.slice(0, 600).filter((r) => approvable(r)).map((r) => r.student_id)) : new Set())} /></th>
            <th className="px-2 font-normal">Student</th><th className="px-2 font-normal">Status</th><th className="px-2 font-normal">Credits</th><th className="px-2 font-normal">Electives</th><th className="px-2 font-normal">Holds</th>{runs && <th className="px-2 font-normal" />}</tr></thead>
            <tbody>{shown.slice(0, 600).map((r) => (
              <tr key={r.student_id} className="border-t border-hair align-top">
                <td className="px-3 py-1.5">{approvable(r) && <input type="checkbox" aria-label={`Select ${r.student_name}`} checked={sel.has(r.student_id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(r.student_id); else n.delete(r.student_id); setSel(n); }} />}</td>
                <td className="px-2 py-1.5"><b>{r.student_name}</b><span className="block text-[11px] text-ink-500">{r.admission_no} · {r.section}{r.roll_no ? ` · roll ${r.roll_no}` : ""}</span></td>
                <td className={`px-2 py-1.5 ${STATUS[r.status]?.[1] ?? ""}`}>{STATUS[r.status]?.[0] ?? r.status}{r.late ? <span className="text-[#7A4A00]"> (late{r.late_fine ? `, Rs ${Number(r.late_fine)} billed` : ""})</span> : null}</td>
                <td className={`px-2 py-1.5 tabular ${r.min_credits != null && Number(r.credits) < Number(r.min_credits) ? "text-down" : ""}`}>{Number(r.credits)}{r.min_credits != null && Number(r.credits) < Number(r.min_credits) ? ` (needs ${Number(r.min_credits)})` : ""}</td>
                <td className="px-2 py-1.5">{r.groups_open > 0 ? <span className="text-[#7A4A00]">{r.groups_open} not chosen</span> : r.courses ? "chosen" : ""}</td>
                <td className="px-2 py-1.5 text-[12px] text-ink-700">{[r.office_hold ? `Office: ${r.office_hold}` : "", ...r.holds.filter((h) => !h.startsWith("Office hold"))].filter(Boolean).join("; ")}
                  {r.prereq_missing ? <span className="block text-[#7A4A00]">Prerequisite missing: {r.prereq_missing}{override ? "" : " (the office approves)"}
                    {runs && <Button size="sm" variant="ghost" disabled={pending || (hold[r.student_id] ?? "").trim().length < 3} title="Uses the reason typed in the box (for example lateral entry)"
                      onClick={() => start(async () => done(await waivePrerequisites(semesterId, r.student_id, hold[r.student_id] ?? "")))}>Waive (reason in the box)</Button>}</span> : null}</td>
                {runs && <td className="px-2 py-1.5"><span className="flex flex-wrap items-center gap-1">
                  {(r.status === "open" || r.status === "held") && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => done(await registerForSemester(r.student_id, semesterId)))}>Register</Button>}
                  {r.office_hold ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => done(await setHold(semesterId, r.student_id, null)))}>Release hold</Button>
                    : r.status !== "approved" && <><Input className="h-7 w-36 text-[12px]" aria-label={`Hold reason for ${r.student_name}`} placeholder={r.prereq_missing ? "Reason (hold or waiver)" : "Hold reason"} value={hold[r.student_id] ?? ""} onChange={(e) => setHoldText({ ...hold, [r.student_id]: e.target.value })} />
                      <Button size="sm" variant="ghost" disabled={pending || (hold[r.student_id] ?? "").trim().length < 3} onClick={() => start(async () => done(await setHold(semesterId, r.student_id, hold[r.student_id])))}>Hold</Button></>}
                </span></td>}
              </tr>))}</tbody></table>
        </CardBody></Card>
        {shown.length > 600 && <p className="text-[12px] text-ink-500">Showing 600 of {shown.length}: choose a section or download the spreadsheet.</p>}
      </>}
    </div>
  );
}

// Electives chosen directly, or ranked by students and allotted here (by CGPA or by who ranked first), then confirmed.
function ElectiveAllotment({ semesterId, mode, allottedAt, onDone }: { semesterId: number; mode: "choose" | "preference"; allottedAt: string | null; onDone: (r: { ok: boolean; message?: string; error?: string }) => void }) {
  const [pending, start] = useTransition();
  const [left, setLeft] = useState<{ count: number; rows: Unallotted[] } | null>(null);
  return (
    <Card><CardHeader title="Electives" /><CardBody className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5"><input type="radio" name="elective-mode" checked={mode === "choose"} disabled={pending} onChange={() => start(async () => onDone(await setElectiveMode(semesterId, "choose")))} />Students choose (first come, while seats last)</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="elective-mode" checked={mode === "preference"} disabled={pending} onChange={() => start(async () => onDone(await setElectiveMode(semesterId, "preference")))} />Students rank, seats are allotted</label>
      </div>
      {mode === "preference" && (allottedAt
        ? <div className="flex flex-wrap items-center gap-2"><span className="text-up">Allotment confirmed {dmy(allottedAt)}.</span><span className="text-ink-500">Change single students by choosing for them in Electives and approvals.</span>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => onDone(await confirmAllotment(semesterId, false)))}>Reopen</Button></div>
        : <>
          <p className="text-[12px] text-ink-500">Students registered for the semester rank the courses of each choice group. Allot when registration closes: students go in order (highest CGPA first, or who ranked first) and each gets their best-ranked course with a seat left and its prerequisites met. Run it again after any change; it replaces only its own earlier allotments. Confirm when it is final.</p>
          <div className="flex flex-wrap gap-2">
            {(["cgpa", "first_come"] as const).map((m) => <Button key={m} size="sm" variant={m === "cgpa" ? "primary" : "subtle"} disabled={pending} onClick={() => start(async () => {
              const r = await allotElectives(semesterId, m);
              onDone(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error });
              if (r.ok) setLeft({ count: r.count, rows: r.unallotted });
            })}>{m === "cgpa" ? "Allot by CGPA" : "Allot by who ranked first"}</Button>)}
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => onDone(await confirmAllotment(semesterId, true)))}>Confirm the allotment</Button>
          </div>
          {left && left.count > 0 && <div className="rounded-sm border border-hair p-2 text-[12px]">
            <p className="font-medium text-[#7A4A00]">Still without a course ({left.count}{left.count > left.rows.length ? `, first ${left.rows.length} shown` : ""})</p>
            <ul>{left.rows.map((u) => <li key={`${u.student_id}-${u.group}`}>{u.name} ({u.admission_no}), {u.group}: {u.ranked ? "every ranked course is full or needs a prerequisite" : "did not rank"}</li>)}</ul>
          </div>}
        </>)}
    </CardBody></Card>
  );
}
