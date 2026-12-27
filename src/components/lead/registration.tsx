"use client";
// Course registration for the desk (head of department, dean, office, examinations department): slips and choices to approve,
// waiting lists, outside credits, and the reports. One table for each; whoever is opened stands at the side with what can be done.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { logDownload } from "@/lib/access-log-client";
import { rejectChoice, approveAll } from "@/app/dashboard/courses/actions";
import { registerForSemester, setHold, approveSlips } from "@/app/dashboard/courses/semester-actions";
import { waivePrerequisites } from "@/app/dashboard/courses/options-actions";
import { creditCertificateLink, moveWaitlist, removeWaitlist, promoteWaitlist, registerWithOverride, releaseUnpaid, recordExternalCreditFor, decideExternalCredit, abcExport, type AbcRow } from "@/app/dashboard/courses/cbcs-actions";
import type { ChangeRow } from "@/app/dashboard/courses/repeat-actions";
import type { PendingRow } from "@/components/courses/courses";
import type { SectionCount } from "@/components/courses/semester-registration";
import type { OutsideBoardRow } from "@/components/courses/outside-courses";
import { sheet } from "@/components/tests/staff";
import { Facts, PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, day, num, openLink, useAct } from "@/components/student/records";
import { Face, Btn, BtnRow, Columns, Filter, FilterBar, Fld, Input, Note, Select } from "@/ui/parts";
import { Bar, Choices, SidePanel } from "@/ui/kit";
import { BlockTicks } from "@/ui/block-ticks";
import { Decisions } from "./decisions";
import { Figures } from "./figures";
import { PickOne } from "./pick";

type Res = { ok: boolean; message?: string; error?: string };
const download = (name: string, head: string[], rows: unknown[][]) => { sheet(name, head, rows); logDownload("CSV", `${name}.csv`, { rows: rows.length }); };
const Download = ({ name, head, rows }: { name: string; head: string[]; rows: unknown[][] }) => <Btn icon="download" disabled={!rows.length} onClick={() => download(name, head, rows)}>Download</Btn>;
export const PLATFORMS = ["SWAYAM", "NPTEL", "MOOC", "Other"];

// ------------------------------------------------------------------ approvals
type BoardRow = { student_id: number; student_name: string; admission_no: string; roll_no: number | null; section_id: number; section: string; status: string; holds: string[]; office_hold: string | null;
  late: boolean; credits: number; courses: number; groups_open: number; registered_at: string | null; approved_at: string | null; late_fine: number | null; min_credits?: number | null; prereq_missing?: string | null };
const WORD: Record<string, string> = { open: "Not registered", held: "On hold", registered: "Waiting", approved: "Approved" };
const isShort = (r: BoardRow) => r.min_credits != null && Number(r.credits) < Number(r.min_credits);
/** What stands in the way of this slip, in words; the first is shown in the list. */
const wrong = (r: BoardRow) => [r.office_hold ? `Office: ${r.office_hold}` : "", ...r.holds.filter((h) => !h.startsWith("Office hold")), r.groups_open > 0 ? `${r.groups_open} elective${r.groups_open > 1 ? "s" : ""} not chosen` : "", r.prereq_missing ? `Missing ${r.prereq_missing}` : "", isShort(r) ? `Below ${num(r.min_credits)} credits` : ""].filter(Boolean);

/** The slips of one section at a time: those ready are ticked and approved together. */
export function RegistrationDesk({ semesterId, sections, runs, override = false }: { semesterId: number; sections: SectionCount[]; runs: boolean; override?: boolean }) {
  // the section with most slips waiting comes first
  const [picked, setSec] = useState<number>(() => [...sections].sort((a, b) => b.registered - a.registered)[0]?.section_id ?? 0);
  const sec = sections.some((x) => x.section_id === picked) ? picked : sections[0]?.section_id ?? 0;
  const [data, setData] = useState<{ sec: number; rows: BoardRow[]; failed: boolean } | null>(null);
  const [again, setAgain] = useState(0);
  const [show, setShow] = useState("");
  const [on, setOn] = useState<Set<string>>(new Set());
  const [open, setOpen] = usePanelOpen<string>(null);
  const { pending, run, problem, said, hush } = useAct();
  useEffect(() => {
    if (!sec) return;
    let stale = false;
    void (createClient().rpc("semester_registration_board" as never, { p_semester: semesterId, p_section: sec, p_status: null } as never) as unknown as Promise<{ data: BoardRow[] | null; error: { message: string } | null }>)
      .then(({ data: d, error }) => { if (!stale) setData({ sec, rows: d ?? [], failed: !!error }); });
    return () => { stale = true; };
  }, [semesterId, sec, again]);
  const rows = data?.rows ?? [], sum = (k: "registered" | "approved" | "open" | "held" | "total") => sections.reduce((n, x) => n + x[k], 0);
  const can = (r: BoardRow) => r.status === "registered" && !r.office_hold && r.groups_open === 0 && !isShort(r) && (override || !r.prereq_missing);
  const shown = rows.filter((r) => !show || r.status === show || (show === "choose" && r.status === "registered" && r.groups_open > 0)), ready = shown.filter(can);
  const now = rows.find((r) => String(r.student_id) === open) ?? null;
  const act = (fn: () => Promise<Res>, after?: () => void) => run(fn, () => { setOn(new Set()); setAgain((n) => n + 1); after?.(); });
  const bar = on.size > 0 ? (
    <div role="group" aria-label="For the chosen ones" className="mb-4 flex min-h-[44px] flex-wrap items-center gap-3"><span className="font-semibold tabular-nums">{on.size} chosen</span>
      <Btn kind="primary" size={28} disabled={pending} onClick={() => act(() => approveSlips(semesterId, [...on].map(Number)))}>{pending ? "Saving" : `Approve ${on.size}`}</Btn><Btn kind="quiet" size={28} disabled={pending} onClick={() => setOn(new Set())}>Clear</Btn></div>
  ) : (
    <FilterBar label="Slips filters" clear={show ? () => setShow("") : null} right={<BtnRow>{ready.length > 0 && <Btn onClick={() => setOn(new Set(ready.map((r) => String(r.student_id))))}>Choose all {ready.length} ready</Btn>}
      <Download name="semester-registration" head={["Student", "Admission no", "Roll", "Section", "Status", "Holds", "Credits", "Courses", "Choices still open", "Late", "Registered", "Approved"]} rows={shown.map((r) => [r.student_name, r.admission_no, r.roll_no, r.section, WORD[r.status],
        [r.office_hold ? `Office: ${r.office_hold}` : "", ...r.holds].filter(Boolean).join("; "), Number(r.credits), r.courses, r.groups_open, r.late ? `yes${r.late_fine ? ` (Rs ${Number(r.late_fine)})` : ""}` : "", r.registered_at ? new Date(r.registered_at).toLocaleDateString("en-IN") : "", r.approved_at ? new Date(r.approved_at).toLocaleDateString("en-IN") : ""])} /></BtnRow>}>
      <Filter label="Section" value={String(sec)} onChange={(v) => { setSec(Number(v)); setOn(new Set()); setOpen(null); }} options={sections.map((x) => ({ value: String(x.section_id), label: `${x.section}${x.registered ? ` (${x.registered} waiting)` : ""}` }))} />
      <Filter label="Show" value={show} changed={!!show} onChange={setShow} options={[{ value: "", label: "Everyone" }, { value: "registered", label: "Waiting" }, { value: "choose", label: "Electives not chosen" }, { value: "open", label: "Not registered" }, { value: "held", label: "On hold" }, { value: "approved", label: "Approved" }]} />
    </FilterBar>
  );
  return (
    <>
      <Figures items={[{ title: "Waiting for approval", value: num(sum("registered")), bad: sum("registered") > 0 }, { title: "Approved", value: num(sum("approved")), word: `/${num(sum("total"))}`, graph: <Bar pct={sum("total") ? (100 * sum("approved")) / sum("total") : 0} label={`${sum("approved")} of ${sum("total")} approved`} /> },
        { title: "Not registered", value: num(sum("open")) }, { title: "On hold", value: num(sum("held")), bad: sum("held") > 0 }]} />
      {problem && !now && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      {!data || data.sec !== sec ? <>{bar}<p role="status">Opening the section</p></> : data.failed ? <Note ok={false}>The list could not be loaded. Refresh the page.</Note> : (
        <>
          {rows.length > 0 && !shown.length ? <>{bar}<p>Nobody here.</p></> : <Records art="no-students" title="Slips" rows={shown} rowKey={(r) => String(r.student_id)} name={(r) => r.student_name} none="No students in this section" page={60} open={open} onOpen={setOpen} tick={{ can, on, set: setOn }} bar={bar}
            cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Admission no.", cell: (r) => r.admission_no, width: "16%" }, { head: "Status", cell: (r) => (r.status === "approved" ? <State kind="ok" word="Approved" /> : <State kind="word" word={WORD[r.status] ?? r.status} />), width: "13%" },
              { head: "Credits", cell: (r) => <span className={isShort(r) ? "text-down" : ""}>{num(r.credits)}</span>, align: "r", width: "9%" }, { head: "What is wrong", cell: (r) => (wrong(r)[0] ? <>{wrong(r)[0]}{wrong(r).length > 1 ? ` and ${wrong(r).length - 1} more` : ""}</> : ""), width: "34%" }]} />}
        </>
      )}
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student_name ?? ""}
        foot={now && can(now) && <Btn kind="primary" disabled={pending} onClick={() => act(() => approveSlips(semesterId, [now.student_id]), () => setOpen(null))}>{pending ? "Saving" : "Approve"}</Btn>}>
        {now && <Slip key={now.student_id} r={now} runs={runs} override={override} semesterId={semesterId} busy={pending} problem={problem} act={act} />}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}

function Slip({ r, runs, override, semesterId, busy, problem, act }: { r: BoardRow; runs: boolean; override: boolean; semesterId: number; busy: boolean; problem: string | null; act: (fn: () => Promise<Res>, after?: () => void) => void }) {
  const [why, setWhy] = useState("");
  const canHold = !r.office_hold && r.status !== "approved", canWaive = !!r.prereq_missing;
  return (
    <div className="space-y-6">
      {problem && <Note ok={false}>{problem}</Note>}
      <Facts facts={[["Admission number", r.admission_no], ["Roll", r.roll_no], ["Section", r.section], ["Status", WORD[r.status] ?? r.status], ["Late", r.late ? (r.late_fine ? `Yes, fee ₹${num(r.late_fine)}` : "Yes") : null], ["Courses", r.courses], ["Credits", `${num(r.credits)}${r.min_credits != null ? `, at least ${num(r.min_credits)}` : ""}`],
        ["Registered", day(r.registered_at)], ["Approved", day(r.approved_at)]]} />
      {wrong(r).length > 0 && <section><h3 className="mb-2 text-[16px] font-semibold">What is wrong</h3><ul className="space-y-1">{wrong(r).map((x) => <li key={x}>{x}</li>)}</ul>{r.prereq_missing && !override && <p className="mt-2">Only the office can approve without it.</p>}</section>}
      {runs && (
        <section className="space-y-3">
          {(r.status === "open" || r.status === "held") && <Btn disabled={busy} onClick={() => act(() => registerForSemester(r.student_id, semesterId))}>Register for the student</Btn>}
          {r.office_hold && <Btn disabled={busy} onClick={() => act(() => setHold(semesterId, r.student_id, null))}>Release the hold</Btn>}
          {(canHold || canWaive) && <>
            <Fld label="Reason" htmlFor="slip-why"><Input required id="slip-why" value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>
            <div className="flex flex-wrap gap-2">
              {canHold && <Btn disabled={busy || why.trim().length < 3} onClick={() => act(() => setHold(semesterId, r.student_id, why), () => setWhy(""))}>Put on hold</Btn>}
              {canWaive && <Btn disabled={busy || why.trim().length < 3} onClick={() => act(() => waivePrerequisites(semesterId, r.student_id, why), () => setWhy(""))}>Allow without {r.prereq_missing}</Btn>}
            </div>
          </>}
        </section>
      )}
    </div>
  );
}

/** Courses chosen by students, waiting (the office, or a lead for their programmes). */
export function ChoiceApprovals({ semesterId, pending, canApprove, more = false }: { semesterId: number; pending: PendingRow[]; canApprove: boolean; more?: boolean }) {
  const { pending: busy, run, problem, said, hush } = useAct();
  const courses = [...new Set(pending.map((p) => p.course))].sort();
  return (
    <section className="mt-9">
      <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="ct-h2 mr-auto">Course choices to approve</h2>
        {canApprove && <Btn disabled={busy} onClick={() => run(() => approveAll(semesterId, pending.map((p) => p.id)))}>{busy ? "Saving" : more ? "Approve the first 500" : `Approve all ${pending.length}`}</Btn>}</div>
      {problem && <div className="mb-3"><Note ok={false}>{problem}</Note></div>}
      <Decisions title="Course choices to approve" none="" yes={{ word: "Approve", done: "Approved" }} no={{ word: "Reject", done: "Rejected", needsNote: true }} noteLabel="Reason if you reject"
        rows={pending.map((p) => ({ id: p.id, name: p.student, photo: p.photo, gender: p.gender, waiting: canApprove, adm: p.adm, course: p.course, facts: [["Admission number", p.adm], ["Course", p.course]] as [string, React.ReactNode][] }))}
        filters={courses.length > 1 ? [{ key: "course", label: "Course", all: "Every course", options: courses.map((c) => ({ value: c, label: c })), test: (r, v) => r.course === v }] : []}
        cols={[{ head: "Student", cell: (r) => <span className="flex items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} size={28} />{r.name}</span>, lead: true }, { head: "Admission no.", cell: (r) => r.adm, width: "22%" }, { head: "Course", cell: (r) => r.course, width: "42%" }]}
        decide={(r, ok, note) => (ok ? approveAll(semesterId, [r.id]) : rejectChoice(semesterId, r.id, note))}
        many={async (ids) => { const r = await approveAll(semesterId, ids); return r.ok ? { done: ids.length, failed: [] } : { done: 0, failed: ids.map((id) => ({ id, error: r.error })) }; }} />
      <Notice said={said} onClose={hush} />
    </section>
  );
}

// ------------------------------------------------------------------ waiting lists
export type BoardWait = { id: number; student_id: number; student_name: string; admission_no: string; programme: string; programme_course_id: number; code: string; name: string;
  place: number; seat_limit: number | null; used: number; shared_limit: number | null; joined_at: string };
type OverrideRow = { id: number; student_name: string | null; admission_no: string | null; course: string | null; kind: string; label: string | null; reason: string; by_name: string | null; created_at: string };
const KIND: Record<string, string> = { prerequisite: "Prerequisite", seat: "Over the seat limit", clash: "Timetable clash", window: "Outside the dates", credit: "Over the credit limit",
  waitlist_move: "Queue moved", waitlist_remove: "Removed from queue", waitlist_promote: "Registered from queue" };

// The courses for the override form, read only when the form is opened (it can be a long list).
async function loadCourseOptions(): Promise<{ value: string; label: string }[]> {
  const db = createClient();
  const { data } = await db.schema("acad" as never).from("programme_course" as never).select("id, semester_no, elective_group, programme_id, course:course_id(code, name)").order("programme_id").limit(2000);
  const pcs = (data ?? []) as unknown as { id: number; semester_no: number; elective_group: string | null; programme_id: number; course: { code: string; name: string } }[];
  const code = await programmeCodes([...new Set(pcs.map((p) => p.programme_id))]);
  return pcs.map((x) => ({ value: String(x.id), label: `${x.course.code} ${x.course.name}, ${code.get(x.programme_id) ?? ""} semester ${x.semester_no}${x.elective_group ? ` (${x.elective_group})` : ""}` }));
}
async function programmeCodes(ids: number[]): Promise<Map<number, string>> {
  const db = createClient(), code = new Map<number, string>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await db.from("programme" as never).select("id, code").in("id", ids.slice(i, i + 300));
    for (const p of (data ?? []) as unknown as { id: number; code: string }[]) code.set(p.id, p.code);
  }
  return code;
}

export function WaitlistDesk({ semesterId, rows, provisional }: { semesterId: number; rows: BoardWait[]; provisional: number }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const { pending, run, problem, said, hush } = useAct();
  const now = rows.find((r) => String(r.id) === open);
  const courses = [...new Map(rows.map((r) => [String(r.programme_course_id), `${r.code} ${r.name}, ${r.programme}`])).entries()];
  return (
    <>
      <Figures items={[{ title: "Students waiting", value: rows.length }, { title: "Full courses", value: courses.length }, { title: "Seats waiting for payment", value: provisional }]} />
      <div className="mb-5 flex flex-wrap gap-2">
        <PanelButton label="Register with an override"><Override semesterId={semesterId} /></PanelButton>
        {provisional > 0 && <PanelButton kind="secondary" label="Release unpaid seats"><div className="space-y-5"><p>{provisional} seat{provisional === 1 ? " is" : "s are"} held until the fee is paid. Releasing cancels the bills past their last day with nothing paid, and the waiting list moves up.</p>
          {problem && <Note ok={false}>{problem}</Note>}<Btn kind="primary" disabled={pending} onClick={() => run(() => releaseUnpaid(semesterId))}>{pending ? "Releasing" : "Release unpaid seats"}</Btn></div></PanelButton>}
        <PanelButton kind="secondary" label="Overrides this semester"><OverrideLog semesterId={semesterId} /></PanelButton>
      </div>
      <Records title="Waiting lists" rows={rows} rowKey={(r) => String(r.id)} name={(r) => r.student_name} none="Nobody is waiting" page={40} open={open} onOpen={setOpen}
        filters={courses.length > 1 ? [{ key: "course", label: "Course", all: "Every course", options: courses.map(([value, label]) => ({ value, label })), test: (r, v) => String(r.programme_course_id) === v }] : []}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Course", cell: (r) => `${r.code} ${r.name}`, width: "30%" }, { head: "Programme", cell: (r) => r.programme, width: "15%" }, { head: "Seats taken", cell: (r) => (r.seat_limit != null ? `${r.used}/${r.seat_limit}` : r.used), align: "r", width: "12%" },
          { head: "Since", cell: (r) => day(r.joined_at), width: "13%" }, { head: "Place", cell: (r) => r.place, align: "r", width: "8%" }]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student_name ?? ""}>{now && <Waits key={now.id} r={now} onDone={() => setOpen(null)} />}</SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
function Waits({ r, onDone }: { r: BoardWait; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [place, setPlace] = useState(String(r.place));
  const { pending, run, problem } = useAct();
  const off = pending || reason.trim().length < 3;
  return (
    <div className="space-y-6">
      <Facts facts={[["Admission number", r.admission_no], ["Course", `${r.code} ${r.name}`], ["Programme", r.programme], ["Seats taken", r.seat_limit != null ? `${r.used}/${r.seat_limit}` : r.used], ["Seats shared by programmes", r.shared_limit], ["Waiting since", day(r.joined_at)], ["Place", r.place]]} />
      <Fld label="Reason" htmlFor="wt-why"><Input required id="wt-why" value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
      {problem && <Note ok={false}>{problem}</Note>}
      <div className="flex flex-wrap gap-2"><Btn kind="primary" disabled={off} onClick={() => run(() => promoteWaitlist(r.id, reason), onDone)}>Register now</Btn><Btn kind="danger" disabled={off} onClick={() => run(() => removeWaitlist(r.id, reason), onDone)}>Remove from the list</Btn></div>
      <Fld label="New place" htmlFor="wt-place"><span className="flex gap-2"><Input id="wt-place" className="w-24!" inputMode="numeric" value={place} onChange={(e) => setPlace(e.target.value)} /><Btn disabled={off || !(Number(place) >= 1)} onClick={() => run(() => moveWaitlist(r.id, Number(place), reason), onDone)}>Move</Btn></span></Fld>
    </div>
  );
}
function Override({ semesterId }: { semesterId: number }) {
  const [courses, setCourses] = useState<{ value: string; label: string }[] | null>(null);
  const [o, setO] = useState({ adm: "", pc: "", reason: "", kinds: ["prerequisite"] });
  const { pending, run, problem, said } = useAct();
  useEffect(() => { void loadCourseOptions().then(setCourses, () => setCourses([])); }, []);
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => registerWithOverride(semesterId, o.adm, Number(o.pc), o.reason, o.kinds), () => setO({ ...o, adm: "", reason: "" })); }}>
      <Fld label="Admission number" htmlFor="ov-adm"><Input required id="ov-adm" value={o.adm} onChange={(e) => setO({ ...o, adm: e.target.value })} /></Fld>
      {courses ? <PickOne label="Course" placeholder="Course code or name" options={courses} value={o.pc} onChange={(pc) => setO({ ...o, pc })} /> : <p role="status">Opening the courses</p>}
      <Fld label="Rules to set aside"><Choices many label="Rules to set aside" value={o.kinds} onChange={(kinds) => setO({ ...o, kinds })} options={["prerequisite", "seat", "clash", "credit"].map((k) => ({ value: k, label: KIND[k] }))} /></Fld>
      <Fld label="Reason" hint="Saved with your name" htmlFor="ov-why"><Input required id="ov-why" value={o.reason} onChange={(e) => setO({ ...o, reason: e.target.value })} /></Fld>
      {problem ? <Note ok={false}>{problem}</Note> : said && !o.adm && <Note ok>{said.text}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !o.adm.trim() || o.reason.trim().length < 3 || !o.pc}>{pending ? "Saving" : "Register"}</Btn>
    </form>
  );
}
function OverrideLog({ semesterId }: { semesterId: number }) {
  const [log, setLog] = useState<OverrideRow[] | null | undefined>(undefined);
  useEffect(() => {
    void (createClient().rpc("registration_override_log" as never, { p_semester: semesterId } as never) as unknown as Promise<{ data: OverrideRow[] | null; error: { message: string } | null }>).then(({ data, error }) => setLog(error ? null : data ?? []));
  }, [semesterId]);
  if (log === undefined) return <p role="status">Opening the list</p>;
  if (!log) return <Note ok={false}>The overrides could not be loaded. Refresh the page.</Note>;
  if (!log.length) return <p>None yet.</p>;
  return <ul className="space-y-3">{log.map((l) => <li key={l.id} className="rounded-[8px] bg-panel p-4"><b className="font-semibold">{l.student_name} {l.admission_no}</b><p>{l.course}</p><p>{KIND[l.kind] ?? l.kind}{l.label ? ` ${l.label}` : ""}: {l.reason}</p><p>{day(l.created_at)}{l.by_name ? `, ${l.by_name}` : ""}</p></li>)}</ul>;
}

// ------------------------------------------------------------------ outside credits
export type DeskExternal = { id: number; student_id: number; student_name: string; admission_no: string; platform: string; course_name: string; provider: string | null; course_code: string | null;
  credits: number; grade: string | null; completed_on: string; has_file: boolean; status: string; note: string | null; created_at: string };
const ABC_HEADERS = ["APAAR_ID", "ADMISSION_NO", "UNIVERSITY_REG_NO", "STUDENT_NAME", "PROGRAMME", "COURSE_CODE", "COURSE_NAME", "CREDITS", "GRADE", "GRADE_POINT", "DATE_EARNED", "SOURCE"];
const REPORT: Record<string, string> = { pending: "Reported, waiting", approved: "Done", rejected: "Not approved" };

export function ExternalCreditDesk({ rows, registered }: { rows: DeskExternal[]; registered: OutsideBoardRow[] }) {
  // approved one by one through the database, which checks the right again for each
  const many = async (ids: number[]) => {
    const db = createClient(); const failed: { id: number; error: string }[] = [];
    for (const id of ids) {
      const { error } = await db.rpc("decide_external_credit" as never, { p_id: id, p_approve: true, p_note: null } as never);
      if (error) failed.push({ id, error: error.code === "P0001" ? error.message : "It could not be approved. Try again." });
    }
    return { done: ids.length - failed.length, failed };
  };
  return (
    <>
      <div className="mb-5 flex flex-wrap gap-2"><PanelButton icon="new" label="Record a course"><Record /></PanelButton><PanelButton kind="secondary" label="Academic Bank of Credits list"><AbcList /></PanelButton></div>
      <Decisions title="Waiting for approval" none="No outside credits are waiting" yes={{ word: "Approve", done: "Approved" }} no={{ word: "Do not approve", done: "Not approved", needsNote: true }} noteLabel="Reason if you do not approve" many={many}
        rows={rows.map((r) => ({ id: r.id, name: r.student_name, waiting: true, r, facts: [["Admission number", r.admission_no], ["Course", `${r.course_code ? `${r.course_code} ` : ""}${r.course_name}`], ["Platform", r.platform], ["Offered by", r.provider], ["Credits", num(r.credits)], ["Grade", r.grade], ["Finished", day(r.completed_on)], ["Certificate", r.has_file ? "Attached" : "Not attached"]] as [string, React.ReactNode][] }))}
        cols={[{ head: "Student", cell: (x) => <StudentName id={x.r.student_id} name={x.name} />, lead: true }, { head: "Course", cell: (x) => x.r.course_name, width: "34%" }, { head: "Platform", cell: (x) => x.r.platform, width: "13%" }, { head: "Finished", cell: (x) => day(x.r.completed_on), width: "14%" }, { head: "Credits", cell: (x) => num(x.r.credits), align: "r", width: "9%" }]}
        decide={(x, ok, note) => decideExternalCredit(x.id, ok, note)} extra={(x) => (x.r.has_file ? <Certificate id={x.id} /> : null)} />
      {registered.length > 0 && <Records title="Outside courses registered this semester" named rows={registered} rowKey={(r) => String(r.id)} name={(r) => r.student_name} none="" page={25}
        filters={[{ key: "report", label: "Report", all: "Any", options: [{ value: "none", label: "Not reported" }, ...Object.entries(REPORT).map(([value, label]) => ({ value, label }))], test: (r, v) => (r.report ?? "none") === v }]}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Course", cell: (r) => `${r.course_code ? `${r.course_code} ` : ""}${r.course_name}${r.required ? " (compulsory)" : ""}`, width: "36%" }, { head: "Platform", cell: (r) => r.platform, width: "12%" }, { head: "Credits", cell: (r) => num(r.credits), align: "r", width: "9%" },
          { head: "Report", cell: (r) => (r.report === "approved" ? <State kind="ok" word="Done" /> : r.report === "rejected" ? <State kind="no" word="Not approved" /> : <State kind="word" word={r.report ? REPORT[r.report] ?? r.report : "Not reported"} />), align: "c", width: "15%" }]} />}
    </>
  );
}
function Certificate({ id }: { id: number }) {
  const { pending, make, problem } = useAct();
  return <div className="space-y-2"><Btn icon="external" disabled={pending} onClick={() => make(() => openLink(() => creditCertificateLink(id)))}>Open the certificate</Btn>{problem && <Note ok={false}>{problem}</Note>}</div>;
}
function Record() {
  const blank = { adm: "", platform: "SWAYAM", courseName: "", provider: "", courseCode: "", credits: "", grade: "", completedOn: "" };
  const [f, setF] = useState(blank);
  const { pending, run, problem, said } = useAct();
  const box = (k: Exclude<keyof typeof blank, "platform">, label: string, rest: React.ComponentProps<typeof Input> = {}) => <Fld label={label} htmlFor={`xc-${k}`}><Input id={`xc-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...rest} /></Fld>;
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => recordExternalCreditFor(f.adm, { ...f, fileKey: null }), () => setF(blank)); }}>
      <p>For a certificate you have seen yourself.</p>
      {box("adm", "Admission number", { required: true })}
      {box("courseName", "Course name", { required: true })}
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Platform" htmlFor="xc-pl"><Select id="xc-pl" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</Select></Fld>
        {box("credits", "Credits", { required: true, inputMode: "decimal" })}{box("completedOn", "Finished on", { required: true, type: "date" })}{box("grade", "Grade")}{box("provider", "Offered by")}{box("courseCode", "Course code")}
      </div>
      {problem ? <Note ok={false}>{problem}</Note> : said && !f.adm && <Note ok>{said.text}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !f.adm.trim() || !f.courseName.trim() || !f.credits || !f.completedOn}>{pending ? "Saving" : "Record"}</Btn>
    </form>
  );
}
function AbcList() {
  const [dates, setDates] = useState(() => { const t = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); return { from: `${t.slice(0, 4)}-01-01`, to: t }; });
  const [abc, setAbc] = useState<AbcRow[] | null>(null);
  const { pending, make, problem } = useAct();
  const missing = abc?.filter((a) => !a.apaar_id).length ?? 0;
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); make(async () => { const r = await abcExport(dates.from, dates.to); if (!r.ok) return r.error; setAbc(r.rows); }); }}>
      <p>One line for each course by APAAR ID. Check the columns against the current NAD template before you upload it.</p>
      <div className="grid grid-cols-2 gap-4"><Fld label="From" htmlFor="abc-f"><Input id="abc-f" type="date" value={dates.from} onChange={(e) => { setAbc(null); setDates({ ...dates, from: e.target.value }); }} /></Fld><Fld label="To" htmlFor="abc-t"><Input id="abc-t" type="date" value={dates.to} onChange={(e) => { setAbc(null); setDates({ ...dates, to: e.target.value }); }} /></Fld></div>
      {problem && <Note ok={false}>{problem}</Note>}
      {!abc ? <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Making the list" : "Make the list"}</Btn> : <>
        <Facts facts={[["Lines", abc.length], ["Without an APAAR ID", missing || null]]} />
        <Download name={`ABC credits ${dates.from} to ${dates.to}`} head={ABC_HEADERS} rows={abc.map((a) => [a.apaar_id, a.admission_no, a.university_reg_no, a.student_name, a.programme, a.course_code, a.course_name, Number(a.credits), a.grade, a.grade_point == null ? null : Number(a.grade_point), a.earned_on ? a.earned_on.slice(0, 10).split("-").reverse().join("/") : "", a.source])} />
      </>}
    </form>
  );
}

// ------------------------------------------------------------------ reports
export type ReportRow = { department: string; programme: string; section_id: number; section: string; total: number; open: number; held: number; registered: number; approved: number; electives_open: number };
export type CourseCount = { course_id: number; code: string; name: string; department: string | null; programmes: string | null; registered: number; approved: number; seat_limit: number | null; shared: boolean };
type ElectiveRow = { id: number; programme: string; semester: number; group: string; seats: number | null; code: string; name: string; used: number };
const VIEWS = [["sections", "Sections"], ["courses", "Courses"], ["electives", "Elective seats"], ["changes", "Withdrawals and retakes"]] as const;
const full = (seats: number | null, used: number) => seats != null && used >= seats;

/** Where registration stands, for the head of department, dean, office and examinations department (each their own sections). */
export function RegistrationReports({ rows, courses, semesterId, scoped }: { rows: ReportRow[]; courses: CourseCount[]; semesterId: number; scoped: boolean }) {
  const [view, setView] = useState<string>("sections");
  const [by, setBy] = useState("section");
  const total = rows.reduce((n, r) => n + r.total, 0), approved = rows.reduce((n, r) => n + r.approved, 0), choose = rows.reduce((n, r) => n + r.electives_open, 0), none = rows.reduce((n, r) => n + r.open, 0);
  // a row for each section, or its programmes or departments added up
  const key = (r: ReportRow) => (by === "department" ? r.department : by === "programme" ? r.programme : String(r.section_id));
  const sums = [...rows.reduce((m, r) => { const x = m.get(key(r)); m.set(key(r), x ? { ...x, total: x.total + r.total, open: x.open + r.open, held: x.held + r.held, registered: x.registered + r.registered, approved: x.approved + r.approved, electives_open: x.electives_open + r.electives_open } : { ...r }); return m; }, new Map<string, ReportRow>()).values()];
  // the graph shows the approved share; ticks under it pick other states, add them up, and narrow the list to them
  const [states, setStates] = useState<string[]>([]);
  const STATES = [{ key: "approved", label: "Approved" }, { key: "registered", label: "Waiting" }, { key: "open", label: "Not registered" }, { key: "held", label: "On hold" }] as const;
  const some = STATES.filter((x) => rows.some((r) => r[x.key] > 0));
  const picked = STATES.filter((x) => states.includes(x.key));
  const counted = (r: ReportRow) => (picked.length ? picked : STATES.slice(0, 1)).reduce((n, x) => n + r[x.key], 0);
  const pctOf = (r: ReportRow) => (r.total ? Math.round((100 * counted(r)) / r.total) : 0);
  const graphed = by !== "section" && sums.length > 1 && sums.length <= 14;
  const listed = graphed && picked.length ? sums.filter((r) => counted(r) > 0) : sums;
  const label = (r: ReportRow) => (by === "department" ? r.department : by === "programme" ? r.programme : r.section), done = (r: ReportRow) => (r.total ? Math.round((100 * r.approved) / r.total) : 0);
  const files = view === "sections" ? <Download name="registration-by-section" head={["Department", "Programme", "Section", "Students", "Not registered", "On hold", "Waiting", "Approved", "Electives not chosen"]} rows={rows.map((r) => [r.department, r.programme, r.section, r.total, r.open, r.held, r.registered, r.approved, r.electives_open])} />
    : view === "courses" ? <Download name="registration-by-course" head={["Code", "Course", "Department", "Programmes", "Registered", "Approved", "Seats"]} rows={courses.map((c) => [c.code, c.name, c.department, c.programmes, c.registered, c.approved, c.seat_limit == null ? "" : `${c.seat_limit}${c.shared ? " (shared)" : ""}`])} /> : undefined;
  return (
    <>
      {total > 0 && <Figures items={[{ title: "Approved", value: `${Math.round((100 * approved) / total)}%`, word: `${num(approved)}/${num(total)}`, graph: <Bar pct={(100 * approved) / total} label={`${approved} of ${total} approved`} /> }, { title: "Not registered", value: num(none), bad: none > 0 }, { title: "Electives not chosen", value: num(choose), bad: choose > 0 }, { title: "Courses", value: num(courses.length) }]} />}
      <FilterBar label="Report filters" right={files}>
        <Filter label="Report" value={view} onChange={setView} options={VIEWS.map(([value, l]) => ({ value, label: l }))} />
        {view === "sections" && <Filter label="By" value={by} onChange={setBy} options={[{ value: "section", label: "Section" }, { value: "programme", label: "Programme" }, { value: "department", label: "Department" }]} />}
      </FilterBar>
      {view === "sections" && <>
        {graphed && <section className="mb-5 rounded-[8px] bg-panel p-5"><h2 className="mb-3 text-[16px] font-semibold">{picked.length ? picked.map((x) => x.label).join(" or ") : "Approved"}, in per cent of students</h2><Columns label="Students" height={150} values format={(n) => `${n}%`} items={sums.map((r) => ({ key: key(r), label: label(r), value: pctOf(r) }))} />
          {some.length > 1 && <BlockTicks label="Registration state" options={some.map((x) => ({ key: x.key, label: x.label }))} value={states} onChange={setStates} />}</section>}
        <Records art="no-students" title="Registration" rows={listed} rowKey={key} name={label} none="No sections on registration yet" page={60} cols={[{ head: by === "department" ? "Department" : by === "programme" ? "Programme" : "Section", cell: label, lead: true }, ...(by === "section" ? [{ head: "Programme", cell: (r: ReportRow) => r.programme, width: "16%" }] : []),
          { head: "Students", cell: (r) => r.total, align: "r", width: "10%" }, { head: "Not registered", cell: (r) => r.open || "", align: "r", width: "12%" }, { head: "On hold", cell: (r) => r.held || "", align: "r", width: "9%" }, { head: "Waiting", cell: (r) => r.registered || "", align: "r", width: "9%" }, { head: "Electives open", cell: (r) => r.electives_open || "", align: "r", width: "12%" },
          { head: "Approved", cell: (r) => <Bar pct={done(r)} label={`${done(r)}% approved`} />, width: "14%" }]} />
      </>}
      {view === "courses" && <Records title="Courses" rows={courses} rowKey={(c) => String(c.course_id)} name={(c) => c.name} none="No course registrations yet" page={60} cols={[{ head: "Course", cell: (c) => `${c.code} ${c.name}`, lead: true }, { head: "Department", cell: (c) => c.department, width: "18%" }, { head: "Programmes", cell: (c) => c.programmes, width: "20%" },
        { head: "Registered", cell: (c) => <span className={full(c.seat_limit, c.registered) ? "text-down" : ""}>{c.registered}</span>, align: "r", width: "10%" }, { head: "Approved", cell: (c) => c.approved, align: "r", width: "10%" }, { head: "Seats", cell: (c) => (c.seat_limit == null ? "" : `${c.seat_limit}${c.shared ? " shared" : ""}`), align: "r", width: "10%" }]} />}
      {view === "electives" && <Read key="e" load={() => loadElectives(semesterId, scoped)}>{(list) => <Records title="Elective seats" rows={list} rowKey={(e) => String(e.id)} name={(e) => e.name} none="No electives. A course becomes one with a choice group, in Settings, Programmes." page={60} cols={[{ head: "Course", cell: (e) => `${e.code} ${e.name}`, lead: true }, { head: "Programme", cell: (e) => `${e.programme}, semester ${e.semester}`, width: "22%" }, { head: "Group", cell: (e) => e.group, width: "20%" }, { head: "Seats taken", cell: (e) => <span className={full(e.seats, e.used) ? "text-down" : ""}>{e.used}{e.seats != null ? ` of ${e.seats}` : ""}</span>, align: "r", width: "12%" }]} />}</Read>}
      {view === "changes" && <Read key="c" load={() => loadChanges(semesterId)}>{(list) => <Records title="Withdrawals and retakes" rows={list} rowKey={(r) => `${r.kind}-${r.admission_no}-${r.course_code}`} name={(r) => r.student_name} none="No withdrawals or retakes this semester" page={60}
        filters={[{ key: "kind", label: "Show", all: "Both", options: [{ value: "withdrawn", label: "Withdrawals" }, { value: "retake", label: "Retakes" }], test: (r, v) => (r.kind === "withdrawn") === (v === "withdrawn") }]}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Section", cell: (r) => r.section_label, width: "14%" }, { head: "Course", cell: (r) => `${r.course_code} ${r.course_name}`, width: "28%" }, { head: "Change", cell: (r) => (r.kind === "withdrawn" ? "Withdrawn (W)" : r.status === "approved" ? "Retake, approved" : "Retake"), width: "16%" }, { head: "Details", cell: (r) => (r.kind === "withdrawn" ? r.reason : r.attend_section ? `With ${r.attend_section}` : ""), width: "20%" }]} />}</Read>}
    </>
  );
}
// A report read only when it is chosen.
function Read<T>({ load, children }: { load: () => Promise<T>; children: (d: T) => React.ReactNode }) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { let live = true; load().then((d) => { if (live) setData(d); }, () => { if (live) setFailed(true); }); return () => { live = false; }; }, []);
  return failed ? <Note ok={false}>It could not be loaded. Refresh the page.</Note> : data == null ? <p role="status">Opening the report</p> : <>{children(data)}</>;
}
async function loadChanges(semesterId: number): Promise<ChangeRow[]> {
  const { data, error } = await createClient().rpc("course_changes_list" as never, { p_semester: semesterId } as never);
  if (error) throw error;
  return (data ?? []) as unknown as ChangeRow[];
}
// Electives (a lead sees their own programmes), programme codes, seats used.
async function loadElectives(semesterId: number, scoped: boolean): Promise<ElectiveRow[]> {
  const db = createClient();
  let q = db.schema("acad" as never).from("programme_course" as never).select("id, semester_no, elective_group, seat_limit, programme_id, course:course_id(code, name, credits)").not("elective_group", "is", null);
  if (scoped) {
    const { data: mine } = await db.rpc("my_scope_programmes" as never);
    q = q.in("programme_id", ((mine ?? []) as unknown as { id: number }[]).map((x) => Number(x.id)));
  }
  const [{ data: pcs, error }, { data: used }] = await Promise.all([q.limit(2000), db.rpc("course_seat_usage" as never, { p_semester: semesterId } as never)]);
  if (error) throw error;
  const rows = (pcs ?? []) as unknown as { id: number; semester_no: number; elective_group: string; seat_limit: number | null; programme_id: number; course: { code: string; name: string } }[];
  const code = await programmeCodes([...new Set(rows.map((r) => r.programme_id))]);
  const usedBy = new Map(((used ?? []) as unknown as { programme_course_id: number; used: number }[]).map((u) => [u.programme_course_id, Number(u.used)]));
  return rows.map((x) => ({ id: x.id, programme: code.get(x.programme_id) ?? "", semester: x.semester_no, group: x.elective_group, seats: x.seat_limit, code: x.course.code, name: x.course.name, used: usedBy.get(x.id) ?? 0 }));
}
