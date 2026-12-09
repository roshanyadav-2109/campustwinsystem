"use client";
import { logDownload } from "@/lib/access-log-client";
import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { openRegistration, registerForSemester, setHold, approveSlips } from "@/app/dashboard/courses/semester-actions";
import { setElectiveMode, allotElectives, confirmAllotment, waivePrerequisites, type Unallotted } from "@/app/dashboard/courses/options-actions";

type Msg = { ok: boolean; text: string } | null;
type Res = { ok: boolean; message?: string; error?: string };
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const dmy = (d: string | null) => (d ? (d.length <= 10 ? new Date(`${d}T00:00:00+05:30`) : new Date(d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
export type MyReg = { status: "open" | "held" | "registered" | "approved"; holds: string[]; late: boolean; late_fine: number | null; fine_charged?: boolean; registered_at: string | null; approved_at: string | null; semester_no: number;
  opens: string | null; closes: string | null; late_until: string | null; fine: number | null; add_drop_until: string | null; blockers: string[] | null; approved_by: string | null };
/** The student's electives, worked out from the course list the page already has. */
export type ElectiveProgress = { groups: number; chosen: number; credits: number; rank: boolean; rejected: { course: string; reason: string | null }[] };

function Step({ n, done, title, side, children }: { n: number; done: boolean; title: string; side?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3 px-4 py-3">
      <span aria-hidden className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] tabular ${done ? "border-ink-900 bg-ink-900 text-white" : "border-hair text-ink-500"}`}>{done ? "✓" : n}</span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className={`font-medium ${done ? "text-ink-700" : "text-ink-900"}`}>{title}<span className="sr-only">{done ? " (done)" : ""}</span></span>{side}</p>
        {children}
      </div>
    </li>
  );
}

// The student's (or a parent's) registration as a checklist: register, electives, approval; the slip once registered.
export function MySemesterRegistration({ semesterId, studentId, reg, onSlip, name, electives }: { semesterId: number; studentId: number; reg: MyReg; onSlip?: boolean; name?: string; electives?: ElectiveProgress }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const blockers = reg.blockers ?? [];
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
  const late = reg.closes && today > reg.closes;
  const registered = reg.status === "registered" || reg.status === "approved";
  const fee = (n: number | null) => (n ? `Rs ${Number(n)}` : "");
  return (
    <Card>
      <CardHeader title={`${name ? `${name}: ` : ""}Semester ${reg.semester_no}`}
        action={<span className="flex items-center gap-3 text-[13px]">
          {electives && <span className="tabular text-ink-900"><b>{electives.credits}</b> credits</span>}
          {registered && !onSlip && !name && <a href="?slip=1" className="text-[#2a5ee0] hover:underline">Slip</a>}</span>} />
      <ol className="divide-y divide-hair text-[13px]">
        <Step n={1} done={registered} title={registered ? `Registered ${dmy(reg.registered_at)}` : reg.status === "held" ? "Register: on hold" : "Register for the semester"}
          side={!registered && reg.closes ? <span className="text-ink-500">by {dmy(reg.closes)}</span> : undefined}>
          {registered && reg.late && <p className="text-ink-700">Late{reg.late_fine ? `: fee ${fee(reg.late_fine)} ${reg.fine_charged ? "billed in Fees" : "applies"}` : ""}.</p>}
          {!registered && <>
            {(reg.opens && today < reg.opens) || reg.late_until ? <p className="text-ink-500">{reg.opens && today < reg.opens ? `Opens ${dmy(reg.opens)}. ` : ""}{reg.late_until ? `Late until ${dmy(reg.late_until)}${reg.fine ? `, fee ${fee(reg.fine)} billed in Fees` : ""}.` : ""}</p> : null}
            {blockers.length > 0 && <ul className="space-y-0.5 text-[#7A4A00]">{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>}
            <Button size="sm" disabled={pending || blockers.length > 0} onClick={() => start(async () => {
              const r = await registerForSemester(studentId, semesterId);
              setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh();
            })}>Register{late && reg.fine ? ` (late fee ${fee(reg.fine)})` : ""}</Button>
          </>}
        </Step>
        {electives && electives.groups > 0 && (
          <Step n={2} done={registered && electives.chosen >= electives.groups} title={electives.rank ? "Rank electives" : "Choose electives"}
            side={<span className="tabular text-ink-500">{electives.chosen} of {electives.groups}{reg.add_drop_until ? `, by ${dmy(reg.add_drop_until)}` : ""}</span>}>
            {!registered && <p className="text-ink-500">After you register.</p>}
            {electives.rejected.map((r, i) => <p key={i} className="text-down">{r.course}: not approved{r.reason ? ` (${r.reason})` : ""}. Choose again.</p>)}
          </Step>
        )}
        <Step n={electives && electives.groups > 0 ? 3 : 2} done={reg.status === "approved"} title={reg.status === "approved" ? `Approved ${dmy(reg.approved_at)}${reg.approved_by ? ` by ${reg.approved_by}` : ""}` : "Approval"}>
          {reg.status === "approved" ? <p className="text-ink-500">To change a course, ask the office.</p>
            : reg.status === "registered" ? <p className="text-ink-500">Waiting for the class teacher or Head of Department.</p> : null}
        </Step>
      </ol>
      {electives && electives.groups === 0 && electives.rejected.length > 0 && <div className="border-t border-hair px-4 py-2 text-[13px] text-down">
        {electives.rejected.map((r, i) => <p key={i}>{r.course}: not approved{r.reason ? ` (${r.reason})` : ""}. Choose again.</p>)}</div>}
      {msg &&<div className="border-t border-hair px-4 py-2"><Note m={msg} /></div>}
    </Card>
  );
}

export type BoardRow = { student_id: number; student_name: string; admission_no: string; roll_no: number | null; section_id: number; section: string; status: string; holds: string[]; office_hold: string | null;
  late: boolean; credits: number; courses: number; groups_open: number; registered_at: string | null; approved_at: string | null; late_fine: number | null; min_credits?: number | null; prereq_missing?: string | null };
export type SectionCount = { section_id: number; section: string; total: number; open: number; held: number; registered: number; approved: number };
const STATUS: Record<string, [string, string]> = { open: ["Not registered", "text-ink-500"], held: ["On hold", "text-[#7A4A00]"], registered: ["Waiting", "text-ink-900"], approved: ["Approved", "text-up"] };

// The approvals board: one section at a time; tick and approve slips; holds and waivers open on tap.
export function RegistrationDesk({ semesterId, sections, runs, summer = false, override = false }: { semesterId: number; sections: SectionCount[]; runs: boolean; summer?: boolean; override?: boolean }) {
  const [picked, setSec] = useState<number>(sections[0]?.section_id ?? 0);
  const sec = sections.some((x) => x.section_id === picked) ? picked : sections[0]?.section_id ?? 0;
  const [rows, setRows] = useState<BoardRow[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!sec) return;
    let stale = false;
    void (createClient().rpc("semester_registration_board" as never, { p_semester: semesterId, p_section: sec, p_status: null } as never) as unknown as Promise<{ data: BoardRow[] | null; error: { message: string } | null }>)
      .then(({ data, error }) => { if (stale) return; setLoadErr(error ? "Couldn't load the list. Refresh the page." : null); setRows(data ?? []); });
    return () => { stale = true; };
  }, [semesterId, sec, tick]);
  const [show, setShow] = useState("all");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const done = (r: Res) => { setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "" }); setSel(new Set()); setTick((n) => n + 1); if (r.ok) router.refresh(); };
  const approvable = (r: BoardRow) => r.status === "registered" && !r.office_hold && r.groups_open === 0 && !(r.min_credits != null && Number(r.credits) < Number(r.min_credits)) && (override || !r.prereq_missing);
  const shown = rows.filter((r) => show === "all" || r.status === show || (show === "choose" && r.status === "registered" && r.groups_open > 0));
  const page = shown.slice(0, 600);
  const ready = page.filter(approvable);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const csv = () => {
    const esc = (v: unknown) => { let x = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const lines = [["Student", "Admission no", "Roll", "Section", "Status", "Holds", "Credits", "Courses", "Choices still open", "Late", "Registered", "Approved"].join(","),
      ...shown.map((r) => [r.student_name, r.admission_no, r.roll_no, r.section, STATUS[r.status]?.[0], [r.office_hold ? `Office: ${r.office_hold}` : "", ...r.holds].filter(Boolean).join("; "), Number(r.credits), r.courses, r.groups_open, r.late ? `yes${r.late_fine ? ` (Rs ${Number(r.late_fine)})` : ""}` : "",
        r.registered_at ? new Date(r.registered_at).toLocaleDateString("en-IN") : "", r.approved_at ? new Date(r.approved_at).toLocaleDateString("en-IN") : ""].map(esc).join(","))];
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "semester-registration.csv"; a.click(); URL.revokeObjectURL(a.href);
    logDownload("CSV", "semester-registration.csv", { rows: shown.length });
  };
  const note = summer ? <p className="text-[13px] text-ink-700">Summer semester: approve course by course below.</p> : null;
  if (!sections.length) return note ?? (runs
    ? <p className="text-[13px] text-ink-700">Registration isn&apos;t open. <Link href="?tab=setup" className="text-[#2a5ee0] hover:underline">Open it in Setup</Link></p>
    : null);
  return (
    <>{note}<Card>
      <CardHeader title="Semester registration" action={<Button size="sm" variant="ghost" onClick={csv}>Download</Button>} />
      <div className="flex flex-wrap items-center gap-2 border-b border-hair px-4 py-2 text-[13px]">
        <Select className="h-8 w-full sm:w-64" aria-label="Section" value={String(sec)} onChange={(e) => { setSec(Number(e.target.value)); setSel(new Set()); }}>
          {sections.map((x) => <option key={x.section_id} value={x.section_id}>{x.section}: {x.approved}/{x.total} approved{x.registered ? `, ${x.registered} waiting` : ""}</option>)}</Select>
        {[["all", `All ${rows.length}`], ["registered", `Waiting ${count("registered")}`], ["choose", "Electives open"], ["open", `Not registered ${count("open")}`], ["held", `On hold ${count("held")}`], ["approved", `Approved ${count("approved")}`]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setShow(k); setSel(new Set()); }} className={`rounded-sm px-2 py-1 ${show === k ? "bg-panel font-medium text-ink-900" : "text-ink-500 hover:text-ink-900"}`}>{l}</button>))}
      </div>
      {loadErr && <p role="alert" className="px-4 pt-2 text-[13px] font-medium text-down">{loadErr}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-[13px]"><thead><tr className="text-left text-[12px] text-ink-500">
          <th className="w-8 px-4 py-2 font-normal"><input type="checkbox" aria-label="Select all ready to approve" disabled={!ready.length} checked={ready.length > 0 && ready.every((r) => sel.has(r.student_id))}
            onChange={(e) => setSel(e.target.checked ? new Set(ready.map((r) => r.student_id)) : new Set())} /></th>
          <th className="px-2 font-normal">Student</th><th className="px-2 font-normal">Status</th><th className="px-2 text-right font-normal">Credits</th><th className="px-2 font-normal">Notes</th>{runs && <th className="px-2 font-normal" />}</tr></thead>
          <tbody>{page.map((r) => <BoardLine key={r.student_id} r={r} semesterId={semesterId} runs={runs} override={override} can={approvable(r)} on={sel.has(r.student_id)} busy={pending}
            flip={() => { const n = new Set(sel); if (n.has(r.student_id)) n.delete(r.student_id); else n.add(r.student_id); setSel(n); }} act={(fn, after) => start(async () => { const r = await fn(); if (r.ok) after?.(); done(r); })} />)}</tbody></table>
        {!page.length && !loadErr && <p className="px-4 py-3 text-[13px] text-ink-500">No students here.</p>}
      </div>
      {shown.length > 600 && <p className="px-4 py-2 text-[12px] text-ink-500">Showing 600 of {shown.length}. Download for the rest.</p>}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-hair bg-surface px-4 py-2">
        <Button size="sm" disabled={pending || !sel.size} onClick={() => start(async () => done(await approveSlips(semesterId, [...sel])))}>Approve{sel.size ? ` ${sel.size}` : ""}</Button>
        {!sel.size && ready.length > 0 && <span className="text-[13px] text-ink-500">{ready.length} ready to approve</span>}
        <Note m={msg} />
      </div>
    </Card></>
  );
}

function BoardLine({ r, semesterId, runs, override, can, on, busy, flip, act }: { r: BoardRow; semesterId: number; runs: boolean; override: boolean; can: boolean; on: boolean; busy: boolean;
  flip: () => void; act: (fn: () => Promise<Res>, after?: () => void) => void }) {
  const [mode, setMode] = useState<null | "hold" | "waive">(null);
  const [why, setWhy] = useState("");
  const short = r.min_credits != null && Number(r.credits) < Number(r.min_credits);
  const notes = [r.office_hold ? `Office: ${r.office_hold}` : "", ...r.holds.filter((h) => !h.startsWith("Office hold"))].filter(Boolean);
  return (
    <tr className="border-t border-hair align-top">
      <td className="px-4 py-1.5">{can && <input type="checkbox" aria-label={`Select ${r.student_name}`} checked={on} onChange={flip} />}</td>
      <td className="px-2 py-1.5"><span className="font-medium text-ink-900">{r.student_name}</span><span className="block text-[11px] text-ink-500">{r.admission_no}{r.roll_no ? ` roll ${r.roll_no}` : ""}</span></td>
      <td className={`px-2 py-1.5 ${STATUS[r.status]?.[1] ?? ""}`}>{STATUS[r.status]?.[0] ?? r.status}{r.late ? <span className="text-ink-500">, late{r.late_fine ? ` Rs ${Number(r.late_fine)}` : ""}</span> : null}</td>
      <td className={`px-2 py-1.5 text-right tabular ${short ? "text-down" : ""}`}>{Number(r.credits)}{short ? ` / ${Number(r.min_credits)}` : ""}</td>
      <td className="px-2 py-1.5 text-[12px] text-ink-700">
        {r.groups_open > 0 && <span className="block text-[#7A4A00]">{r.groups_open} elective{r.groups_open > 1 ? "s" : ""} not chosen</span>}
        {notes.length > 0 && <span className="block">{notes.join("; ")}</span>}
        {r.prereq_missing && <span className="block text-[#7A4A00]">Missing {r.prereq_missing}{override ? "" : " (office approves)"}</span>}
      </td>
      {runs && <td className="px-2 py-1.5"><span className="flex flex-wrap items-center justify-end gap-1">
        {mode ? <>
          <label className="text-[12px] text-ink-700">Reason<Input required autoFocus className="h-7 w-40 text-[12px]" aria-label={`${mode === "hold" ? "Hold" : "Waiver"} reason for ${r.student_name}`} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
          <Button size="sm" disabled={busy || why.trim().length < 3} onClick={() => act(() => (mode === "hold" ? setHold(semesterId, r.student_id, why) : waivePrerequisites(semesterId, r.student_id, why)), () => { setMode(null); setWhy(""); })}>{mode === "hold" ? "Hold" : "Waive"}</Button>
          <Button size="sm" variant="ghost" onClick={() => { setMode(null); setWhy(""); }}>Cancel</Button></>
          : <>
          {(r.status === "open" || r.status === "held") && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => registerForSemester(r.student_id, semesterId))}>Register</Button>}
          {r.prereq_missing && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMode("waive")}>Waive</Button>}
          {r.office_hold ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => setHold(semesterId, r.student_id, null))}>Release hold</Button>
            : r.status !== "approved" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMode("hold")}>Hold</Button>}</>}
      </span></td>}
    </tr>
  );
}

// Setup: the registration dates (examinations department).
export function RegistrationDates({ semesterId, opened, semester }: { semesterId: number; opened: boolean;
  semester: { registration_opens: string | null; registration_closes: string | null; late_until: string | null; late_fine: number | null } }) {
  const [f, setF] = useState({ opens: semester.registration_opens ?? "", closes: semester.registration_closes ?? "", late: semester.late_until ?? "", fine: semester.late_fine != null ? String(Number(semester.late_fine)) : "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card><CardHeader title="Registration dates" action={<Note m={msg} />} /><CardBody className="space-y-3 text-[13px]">
      <div className="grid gap-3 sm:grid-cols-4">
        <label>Opens<Input type="date" className="mt-1" aria-label="Registration opens" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></label>
        <label>Closes<Input required type="date" className="mt-1" aria-label="Registration closes" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></label>
        <label>Late until<Input type="date" className="mt-1" aria-label="Late registration until" value={f.late} onChange={(e) => setF({ ...f, late: e.target.value })} /></label>
        <label>Late fee (Rs)<Input className="mt-1" inputMode="decimal" aria-label="Late fee" value={f.fine} onChange={(e) => setF({ ...f, fine: e.target.value })} /></label>
      </div>
      <Button size="sm" disabled={pending || !f.closes || (f.fine.trim() !== "" && !(Number(f.fine) >= 0))} onClick={() => start(async () => {
        const r = await openRegistration(semesterId, f.opens || null, f.closes, f.late || null, f.fine ? Number(f.fine) : null);
        setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); if (r.ok) router.refresh();
      })}>{opened ? "Save dates and add new students" : "Open registration"}</Button>
    </CardBody></Card>
  );
}

// Setup: electives chosen directly, or ranked by students and allotted here (by CGPA or by who ranked first), then confirmed.
export function ElectiveAllotment({ semesterId, mode, allottedAt }: { semesterId: number; mode: "choose" | "preference"; allottedAt: string | null }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const router = useRouter();
  const onDone = (r: Res) => { setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "" }); if (r.ok) router.refresh(); };
  const [left, setLeft] = useState<{ count: number; rows: Unallotted[] } | null>(null);
  return (
    <Card><CardHeader title="Electives" action={<Note m={msg} />} /><CardBody className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5"><input type="radio" name="elective-mode" checked={mode === "choose"} disabled={pending} onChange={() => start(async () => onDone(await setElectiveMode(semesterId, "choose")))} />Students choose, first come</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="elective-mode" checked={mode === "preference"} disabled={pending} onChange={() => start(async () => onDone(await setElectiveMode(semesterId, "preference")))} />Students rank, you allot</label>
      </div>
      {mode === "preference" && (allottedAt
        ? <div className="flex flex-wrap items-center gap-2"><span className="text-up">Allotment confirmed {dmy(allottedAt)}.</span>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => onDone(await confirmAllotment(semesterId, false)))}>Reopen</Button></div>
        : <>
          <div className="flex flex-wrap gap-2">
            {(["cgpa", "first_come"] as const).map((m) => <Button key={m} size="sm" variant={m === "cgpa" ? "primary" : "subtle"} disabled={pending} onClick={() => start(async () => {
              const r = await allotElectives(semesterId, m);
              onDone(r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error });
              if (r.ok) setLeft({ count: r.count, rows: r.unallotted });
            })}>{m === "cgpa" ? "Allot by CGPA" : "Allot by who ranked first"}</Button>)}
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => onDone(await confirmAllotment(semesterId, true)))}>Confirm allotment</Button>
          </div>
          {left && left.count > 0 && <div className="rounded-sm border border-hair p-2 text-[12px]">
            <p className="font-medium text-[#7A4A00]">Still without a course ({left.count}{left.count > left.rows.length ? `, first ${left.rows.length} shown` : ""})</p>
            <ul>{left.rows.map((u) => <li key={`${u.student_id}-${u.group}`}>{u.name} ({u.admission_no}), {u.group}: {u.ranked ? "every ranked course is full or needs a prerequisite" : "did not rank"}</li>)}</ul>
          </div>}
        </>)}
    </CardBody></Card>
  );
}
