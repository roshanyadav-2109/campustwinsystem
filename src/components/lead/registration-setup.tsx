"use client";
// Setting up course registration: every setting is a row with what it is now, and opens at the side. The lists that belong to the
// set-up (open electives, fees, prerequisites, outside courses) stand under them, one at a time.
import { useState } from "react";
import { registerCore } from "@/app/dashboard/courses/actions";
import { openRegistration } from "@/app/dashboard/courses/semester-actions";
import { setElectiveMode, allotElectives, confirmAllotment, type Unallotted } from "@/app/dashboard/courses/options-actions";
import { saveCbcsRules, saveAddDrop, saveCourseFee, offerOpenElective, savePrereqGrade } from "@/app/dashboard/courses/cbcs-actions";
import { saveChangeRules } from "@/app/dashboard/courses/repeat-actions";
import { saveOutsideRule, saveOutsideCourse, removeOutsideCourse, type OutsideRule, type OutsideCourseInput } from "@/app/dashboard/courses/outside-actions";
import type { ChangeRules } from "@/components/courses/repeat-withdraw";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, day, money, num, useAct } from "@/components/student/records";
import { Btn, Empty, Fld, Input, Note, Select } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, Icon, SidePanel } from "@/ui/kit";
import { PLATFORMS } from "./registration";
import { PickOne } from "./pick";

export type CbcsSettings = { clash_mode: "off" | "warn" | "block"; pay_to_confirm: boolean; fee_per_credit: number | null; pay_days: number; oe_other_dept: boolean; can_edit: boolean };
export type WindowChange = { field: string; old_value: string | null; new_value: string | null; reason: string | null; changed_by: string; changed_at: string };
export type OpenRow = { programme_course_id: number; course_id: number; code: string; name: string; department: string | null; programme: string; semester_no: number; elective_group: string; seat_limit: number | null; used: number; waiting: number };
type FeeRow = { id: number; label: string; fee: number | null; credits: number };
type PrereqRow = { course_id: number; needs_course_id: number; course: string; needs: string; kind: string; min_point: number | null };
type Named = { id: number; label: string };
export type OutsideListRow = { id: number; programme_id: number | null; programme: string | null; semester_no: number | null; platform: string; course_name: string;
  provider: string | null; course_code: string | null; link: string | null; credits: number | null; registered: number };
export type OutsideSetup = { rule: OutsideRule; can_edit: boolean; programmes: { id: number; code: string; name: string; rule: OutsideRule | null }[]; courses: OutsideListRow[] };
const RULES: { v: OutsideRule; label: string; hint: string }[] = [
  { v: "report", label: "Report after finishing only", hint: "No registration. Students report a finished course with its certificate." },
  { v: "list", label: "Choose from the list", hint: "Students register for courses from your list only." },
  { v: "all", label: "All compulsory", hint: "Every course on the list for the student's programme and semester is on their registration." },
  { v: "free", label: "Free choice", hint: "No list. Students register any outside course." },
];
const ruleLabel = (r: string) => RULES.find((x) => x.v === r)?.label ?? r;
const CLASH = { off: "Clashes not checked", warn: "Clashes warned about", block: "Clashes blocked" };

export type SetupData = {
  semesterId: number;
  dates: { opened: boolean; registration_opens: string | null; registration_closes: string | null; late_until: string | null; late_fine: number | null } | null;
  electives: { mode: "choose" | "preference"; allottedAt: string | null } | null;
  core: boolean;
  cbcs: { settings: CbcsSettings; opens: string | null; closes: string | null; regCloses: string | null; history: WindowChange[]; fees: FeeRow[]; open: OpenRow[]; courses: Named[]; programmes: Named[]; prereqs: PrereqRow[] } | null;
  outside: OutsideSetup | null;
  change: ChangeRules | null;
};
type Key = "dates" | "adddrop" | "rules" | "electives" | "core" | "outside" | "change";

export function RegistrationSetup({ d }: { d: SetupData }) {
  const [open, setOpen] = usePanelOpen<Key>(null);
  const c = d.cbcs, span = (a: string | null, b: string | null, none: string) => (a && b ? `${day(a)} to ${day(b)}` : b ? `Until ${day(b)}` : a ? `From ${day(a)}` : none);
  const rows: { key: Key; title: string; now: string; act?: boolean }[] = [
    ...(d.dates ? [{ key: "dates" as const, title: "Registration dates", now: d.dates.opened ? span(d.dates.registration_opens, d.dates.registration_closes, "Open") : "Not open yet", act: !d.dates.opened }] : []),
    ...(c ? [{ key: "adddrop" as const, title: "Add and drop", now: span(c.opens, c.closes, "No dates") }] : []),
    ...(d.electives ? [{ key: "electives" as const, title: "How electives are given", now: d.electives.mode === "choose" ? "Students choose, first come" : d.electives.allottedAt ? `Allotted ${day(d.electives.allottedAt)}` : "Students rank, seats not allotted", act: d.electives.mode === "preference" && !d.electives.allottedAt }] : []),
    ...(c ? [{ key: "rules" as const, title: "Registration rules", now: `${CLASH[c.settings.clash_mode]}${c.settings.pay_to_confirm ? ", pay to confirm" : ""}` }] : []),
    ...(d.core ? [{ key: "core" as const, title: "Core courses", now: "Add what is missing" }] : []),
    ...(d.change ? [{ key: "change" as const, title: "Withdraw and retake", now: [d.change.withdraw_until ? `Withdraw until ${day(d.change.withdraw_until)}` : "No withdrawing", d.change.redo ? "retakes allowed" : "no retakes"].join(", ") }] : []),
    ...(d.outside ? [{ key: "outside" as const, title: "Outside courses", now: ruleLabel(d.outside.rule) }] : []),
  ];
  if (!rows.length) return <Empty icon="exams" title="Nothing to set here" />;
  const title = rows.find((r) => r.key === open)?.title ?? "";
  return (
    <>
      <ul className="mb-9 grid gap-3 rounded-[8px] bg-panel p-4 sm:grid-cols-2 lg:grid-cols-3">{rows.map((r) => (
        <li key={r.key}><button type="button" aria-expanded={open === r.key} className="flex h-full min-h-[64px] w-full items-center gap-3 rounded-[8px] bg-white px-4 py-3 text-left hover:bg-[var(--k-onh)]" onClick={() => setOpen(r.key)}>
          <span className="min-w-0 flex-1"><b className="block font-semibold">{r.title}</b><span className="block break-words">{r.act && <span className="mr-1 inline-block align-[-3px] text-down"><Icon name="warning-circle" size={16} /></span>}{r.now}</span></span><Icon name="caret-right" size={14} /></button></li>
      ))}</ul>
      {c && <OpenElectives open={c.open} courses={c.courses} programmes={c.programmes} edit={c.settings.can_edit} />}
      {c && c.settings.pay_to_confirm && c.fees.length > 0 && <Fees fees={c.fees} perCredit={c.settings.fee_per_credit} edit={c.settings.can_edit} />}
      {c && c.prereqs.length > 0 && <Prerequisites rows={c.prereqs} edit={c.settings.can_edit} />}
      {d.outside && (d.outside.rule === "list" || d.outside.rule === "all" || d.outside.programmes.some((p) => p.rule === "list" || p.rule === "all")) && <OutsideList data={d.outside} />}
      <SidePanel open={!!open} onClose={() => setOpen(null)} title={title}>
        {open === "dates" && d.dates && <Dates semesterId={d.semesterId} s={d.dates} />}
        {open === "adddrop" && c && <AddDrop semesterId={d.semesterId} c={c} />}
        {open === "electives" && d.electives && <Electives semesterId={d.semesterId} mode={d.electives.mode} allottedAt={d.electives.allottedAt} />}
        {open === "rules" && c && <Rules s={c.settings} />}
        {open === "core" && <Core semesterId={d.semesterId} />}
        {open === "change" && d.change && <Change rules={d.change} />}
        {open === "outside" && d.outside && <Outside data={d.outside} />}
      </SidePanel>
    </>
  );
}

const Said = ({ problem, said }: { problem: string | null; said: { text: string } | null }) => (problem ? <Note ok={false}>{problem}</Note> : said ? <Note ok>{said.text}</Note> : null);

function Dates({ semesterId, s }: { semesterId: number; s: NonNullable<SetupData["dates"]> }) {
  const [f, setF] = useState({ opens: s.registration_opens ?? "", closes: s.registration_closes ?? "", late: s.late_until ?? "", fine: s.late_fine != null ? String(Number(s.late_fine)) : "" });
  const { pending, run, problem, said } = useAct();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => openRegistration(semesterId, f.opens || null, f.closes, f.late || null, f.fine ? Number(f.fine) : null)); }}>
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Opens" htmlFor="rd-o"><Input id="rd-o" type="date" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></Fld>
        <Fld label="Closes" htmlFor="rd-c"><Input required id="rd-c" type="date" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></Fld>
        <Fld label="Late until" htmlFor="rd-l"><Input id="rd-l" type="date" value={f.late} onChange={(e) => setF({ ...f, late: e.target.value })} /></Fld>
        <Fld label="Late fee in ₹" htmlFor="rd-f"><Input id="rd-f" inputMode="decimal" value={f.fine} onChange={(e) => setF({ ...f, fine: e.target.value })} /></Fld>
      </div>
      <Said problem={problem} said={said} />
      <Btn type="submit" kind="primary" disabled={pending || !f.closes || (f.fine.trim() !== "" && !(Number(f.fine) >= 0))}>{pending ? "Saving" : s.opened ? "Save dates and add new students" : "Open registration"}</Btn>
    </form>
  );
}

function AddDrop({ semesterId, c }: { semesterId: number; c: NonNullable<SetupData["cbcs"]> }) {
  const [w, setW] = useState({ opens: c.opens ?? "", closes: c.closes ?? "", reason: "" });
  const { pending, run, problem, said } = useAct();
  const edit = c.settings.can_edit;
  return (
    <div className="space-y-6">
      <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveAddDrop(semesterId, w.opens, w.closes, w.reason)); }}>
        {c.regCloses && <p>Registration closes {day(c.regCloses)}.</p>}
        <div className="grid grid-cols-2 gap-4">
          <Fld label="Opens" htmlFor="ad-o"><Input id="ad-o" type="date" disabled={!edit} value={w.opens} onChange={(e) => setW({ ...w, opens: e.target.value })} /></Fld>
          <Fld label="Closes" htmlFor="ad-c"><Input id="ad-c" type="date" disabled={!edit} value={w.closes} onChange={(e) => setW({ ...w, closes: e.target.value })} /></Fld>
        </div>
        {edit && <Fld label="Reason for the change" htmlFor="ad-r"><Input id="ad-r" value={w.reason} onChange={(e) => setW({ ...w, reason: e.target.value })} /></Fld>}
        <Said problem={problem} said={said} />
        {edit && <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save dates"}</Btn>}
      </form>
      {c.history.length > 0 && <section><h3 className="mb-2 text-[16px] font-semibold">Changes so far</h3>
        <ul className="space-y-3">{c.history.map((h, i) => <li key={i} className="rounded-[8px] bg-panel p-4"><b className="font-semibold">{h.field}</b><p>From {h.old_value ? day(h.old_value) : "none"} to {h.new_value ? day(h.new_value) : "none"}</p>{h.reason && <p>{h.reason}</p>}<p>{day(h.changed_at)}, {h.changed_by}</p></li>)}</ul></section>}
    </div>
  );
}

function Electives({ semesterId, mode, allottedAt }: { semesterId: number; mode: "choose" | "preference"; allottedAt: string | null }) {
  const [left, setLeft] = useState<{ count: number; rows: Unallotted[] } | null>(null);
  const { pending, run, problem, said } = useAct();
  const allot = (by: "cgpa" | "first_come") => run(async () => {
    const r = await allotElectives(semesterId, by);
    if (!r.ok) return { ok: false, error: r.error };
    setLeft({ count: r.count, rows: r.unallotted });
    return { ok: true, message: r.message };
  });
  return (
    <div className="space-y-6">
      <Choices label="How electives are given" disabled={pending} value={mode} onChange={([v]) => run(() => setElectiveMode(semesterId, v as "choose" | "preference"))} options={[{ value: "choose", label: "Students choose, first come" }, { value: "preference", label: "Students rank, you allot" }]} />
      {mode === "preference" && (allottedAt ? <><p>The allotment was confirmed on {day(allottedAt)}.</p><Btn disabled={pending} onClick={() => run(() => confirmAllotment(semesterId, false))}>Open it again</Btn></> : <>
        <p>Allot after registration closes. Each student gets the best-ranked course with a free seat. Do it again after changes, then confirm.</p>
        <div className="flex flex-wrap gap-2"><Btn disabled={pending} onClick={() => allot("cgpa")}>Allot by CGPA</Btn><Btn disabled={pending} onClick={() => allot("first_come")}>Allot by who ranked first</Btn></div>
        <Btn kind="primary" disabled={pending} onClick={() => run(() => confirmAllotment(semesterId, true))}>Confirm the allotment</Btn>
      </>)}
      <Said problem={problem} said={said} />
      {left && left.count > 0 && <section><h3 className="mb-2 text-[16px] font-semibold">{left.count} still without a course</h3>
        <ul className="space-y-2">{left.rows.map((u) => <li key={`${u.student_id}-${u.group}`} className="rounded-[8px] bg-panel px-4 py-3"><b className="font-semibold">{u.name} {u.admission_no}</b><p>{u.group}: {u.ranked ? "every ranked course is full or needs a prerequisite" : "did not rank"}</p></li>)}</ul>
        {left.count > left.rows.length && <p className="mt-2">The first {left.rows.length} are shown.</p>}</section>}
    </div>
  );
}

function Rules({ s: now }: { s: CbcsSettings }) {
  const [s, setS] = useState({ clash: now.clash_mode as string, pay: now.pay_to_confirm, perCredit: now.fee_per_credit == null ? "" : String(Number(now.fee_per_credit)), payDays: String(now.pay_days), oeOtherDept: now.oe_other_dept });
  const { pending, run, problem, said } = useAct();
  const edit = now.can_edit;
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveCbcsRules(s)); }}>
      <Fld label="Timetable clashes"><Choices label="Timetable clashes" disabled={!edit} value={s.clash} onChange={([clash]) => setS({ ...s, clash })} options={[{ value: "off", label: "Not checked" }, { value: "warn", label: "Warn the student" }, { value: "block", label: "Block, the office may override" }]} /></Fld>
      <Checkbox label="Open electives only from another department" disabled={!edit} checked={s.oeOtherDept} onChange={(e) => setS({ ...s, oeOtherDept: e.target.checked })} />
      <Checkbox label="Pay to confirm" help="An elective stays provisional until its fee is paid" disabled={!edit} checked={s.pay} onChange={(e) => setS({ ...s, pay: e.target.checked })} />
      <div className="grid grid-cols-2 gap-4"><Fld label="Fee per credit in ₹" htmlFor="ru-pc"><Input id="ru-pc" disabled={!edit} inputMode="decimal" value={s.perCredit} onChange={(e) => setS({ ...s, perCredit: e.target.value })} /></Fld>
        <Fld label="Days to pay" htmlFor="ru-dp"><Input id="ru-dp" disabled={!edit} inputMode="numeric" value={s.payDays} onChange={(e) => setS({ ...s, payDays: e.target.value })} /></Fld></div>
      <Said problem={problem} said={said} />
      {edit && <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save rules"}</Btn>}
    </form>
  );
}

function Core({ semesterId }: { semesterId: number }) {
  const { pending, run, problem, said } = useAct();
  return <div className="space-y-5"><p>Adds every student&apos;s core courses for this semester. Pressing it again adds only what is missing.</p><Said problem={problem} said={said} /><Btn kind="primary" disabled={pending} onClick={() => run(() => registerCore(semesterId))}>{pending ? "Adding" : "Register core courses"}</Btn></div>;
}

function Change({ rules }: { rules: ChangeRules }) {
  const [redo, setRedo] = useState(rules.redo);
  const [core, setCore] = useState(rules.withdraw_core);
  const [fee, setFee] = useState(rules.repeat_fee == null ? "" : String(Number(rules.repeat_fee)));
  const [attempts, setAttempts] = useState(rules.max_attempts == null ? "" : String(rules.max_attempts));
  const [until, setUntil] = useState(rules.withdraw_until ?? "");
  const { pending, run, problem, said } = useAct();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveChangeRules(redo, core, fee, attempts, rules.semester_id, until)); }}>
      <Fld label="Last day to withdraw" hint={rules.add_drop_until ? `Empty: not allowed. Add and drop ends ${day(rules.add_drop_until)}` : "Empty: not allowed"} htmlFor="wr-u"><Input id="wr-u" type="date" value={until} min={rules.add_drop_until ?? rules.starts_on ?? undefined} max={rules.ends_on ?? undefined} onChange={(e) => setUntil(e.target.value)} /></Fld>
      <Checkbox label="Students may withdraw from core courses themselves" checked={core} onChange={(e) => setCore(e.target.checked)} />
      <Checkbox label="Students may retake a failed or withdrawn course" help="They attend with a junior section" checked={redo} onChange={(e) => setRedo(e.target.checked)} />
      {redo && <div className="grid grid-cols-2 gap-4"><Fld label="Fee per retake in ₹" htmlFor="wr-f"><Input id="wr-f" inputMode="decimal" placeholder="None" value={fee} onChange={(e) => setFee(e.target.value)} /></Fld><Fld label="Most attempts" htmlFor="wr-a"><Input id="wr-a" inputMode="numeric" placeholder="Any" value={attempts} onChange={(e) => setAttempts(e.target.value)} /></Fld></div>}
      <Said problem={problem} said={said} />
      <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Btn>
    </form>
  );
}

function Outside({ data }: { data: OutsideSetup }) {
  const [rule, setRule] = useState<OutsideRule>(data.rule);
  const [own, setOwn] = useState<Record<number, OutsideRule | "">>(() => Object.fromEntries(data.programmes.map((p) => [p.id, p.rule ?? ""])));
  const { pending, run, problem, said } = useAct();
  return (
    <div className="space-y-6">
      <Fld label="Rule of the institution"><Choices label="Rule of the institution" disabled={!data.can_edit} value={rule} onChange={([v]) => setRule(v as OutsideRule)} options={RULES.map((r) => ({ value: r.v, label: r.label }))} /></Fld>
      <p>{RULES.find((r) => r.v === rule)?.hint} Finished courses are always reported under Outside credits. UGC allows up to 40% of a semester&apos;s credits through SWAYAM.</p>
      <Said problem={problem} said={said} />
      {data.can_edit && <Btn kind="primary" disabled={pending || rule === data.rule} onClick={() => run(() => saveOutsideRule(rule, null))}>{pending ? "Saving" : "Save the rule"}</Btn>}
      {data.programmes.length > 0 && <details open={data.programmes.some((p) => p.rule)}><summary className="cursor-pointer font-semibold">A different rule for some programmes</summary>
        <div className="mt-4 space-y-4">{data.programmes.map((p) => (
          <Fld key={p.id} label={`${p.code} ${p.name}`} htmlFor={`or-${p.id}`}><Select id={`or-${p.id}`} disabled={!data.can_edit || pending} value={own[p.id] ?? ""} onChange={(e) => { const v = e.target.value as OutsideRule | ""; setOwn({ ...own, [p.id]: v }); run(() => saveOutsideRule(v, p.id)); }}>
            <option value="">Same as the institution</option>{RULES.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}</Select></Fld>
        ))}</div></details>}
    </div>
  );
}

// ------------------------------------------------------------------ the lists
function OpenElectives({ open, courses, programmes, edit }: { open: OpenRow[]; courses: Named[]; programmes: Named[]; edit: boolean }) {
  const [adding, setAdding] = usePanelOpen<true>(null);
  return (
    <>
      <Records title="Open electives" named rows={open} rowKey={(r) => String(r.programme_course_id)} name={(r) => r.name} none="None offered" page={12} right={edit && <Btn icon="new" onClick={() => setAdding(true)}>Offer a course</Btn>}
        cols={[{ head: "Course", cell: (r) => `${r.code} ${r.name}`, lead: true }, { head: "Department", cell: (r) => r.department, width: "18%" }, { head: "Programme", cell: (r) => `${r.programme}, semester ${r.semester_no}`, width: "19%" }, { head: "Group", cell: (r) => r.elective_group, width: "15%" },
          { head: "Seats taken", cell: (r) => (r.seat_limit != null ? `${r.used} of ${r.seat_limit}` : r.used), align: "r", width: "11%" }, { head: "Waiting", cell: (r) => r.waiting || "", align: "r", width: "9%" }]} />
      <SidePanel open={!!adding} onClose={() => setAdding(null)} title="Offer an open elective"><Offer courses={courses} programmes={programmes} /></SidePanel>
    </>
  );
}
function Offer({ courses, programmes }: { courses: Named[]; programmes: Named[] }) {
  const [oe, setOe] = useState({ course: "", progs: [] as string[], sem: "1", group: "Open elective", seats: "" });
  const { pending, run, problem, said } = useAct();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => offerOpenElective(Number(oe.course), oe.progs.map(Number), Number(oe.sem), oe.group, oe.seats)); }}>
      <PickOne label="Course" placeholder="Course code or name" options={courses.map((c) => ({ value: String(c.id), label: c.label }))} value={oe.course} onChange={(course) => setOe({ ...oe, course })} />
      <div className="grid grid-cols-2 gap-4"><Fld label="Semester" htmlFor="oe-s"><Input required id="oe-s" inputMode="numeric" value={oe.sem} onChange={(e) => setOe({ ...oe, sem: e.target.value })} /></Fld><Fld label="Seats in each programme" htmlFor="oe-n"><Input id="oe-n" inputMode="numeric" placeholder="No limit" value={oe.seats} onChange={(e) => setOe({ ...oe, seats: e.target.value })} /></Fld></div>
      <Fld label="Choice group" htmlFor="oe-g"><Input required id="oe-g" value={oe.group} onChange={(e) => setOe({ ...oe, group: e.target.value })} /></Fld>
      <Fld label="Programmes"><Choices many label="Programmes" value={oe.progs} onChange={(progs) => setOe({ ...oe, progs })} options={programmes.map((p) => ({ value: String(p.id), label: p.label }))} /></Fld>
      <Said problem={problem} said={said} />
      <Btn type="submit" kind="primary" disabled={pending || !oe.course || !oe.progs.length || !(Number(oe.sem) >= 1)}>{pending ? "Saving" : "Offer"}</Btn>
    </form>
  );
}

/** A list whose rows hold one value to change: it is typed at the side. */
function OneValue<T extends { key: string; title: string }>({ title, rows, head, now, field, hint, first, edit, save }: {
  title: string; rows: T[]; head: string; now: (r: T) => React.ReactNode; field: string; hint: string; first: (r: T) => string; edit: (r: T) => boolean; save: (r: T, v: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
}) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const [v, setV] = useState("");
  const { pending, run, problem, said, hush, setProblem } = useAct();
  const row = rows.find((r) => r.key === open);
  const any = rows.some(edit);
  return (
    <>
      <Records title={title} named rows={rows} rowKey={(r) => r.key} name={(r) => r.title} none="" page={12} open={open} onOpen={any ? (k) => { setProblem(null); setV(first(rows.find((r) => r.key === k)!)); setOpen(k); } : undefined} cols={[{ head: "Course", cell: (r) => r.title, lead: true }, { head, cell: now, align: "r", width: "26%" }]} />
      <SidePanel open={!!row} onClose={() => setOpen(null)} title={title}>
        {row && <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => save(row, v), () => setOpen(null)); }}>
          <p className="font-semibold">{row.title}</p>
          {edit(row) ? <><Fld label={field} hint={hint} htmlFor="one-v"><Input id="one-v" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></Fld>
            {problem && <Note ok={false}>{problem}</Note>}<Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Btn></> : <Facts facts={[[head, now(row)]]} />}
        </form>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
function Fees({ fees, perCredit, edit }: { fees: FeeRow[]; perCredit: number | null; edit: boolean }) {
  return <OneValue title="Fee per elective" head="Fee" field="Own fee in ₹" hint={perCredit != null ? "Empty: by its credits" : "Empty: no fee"} rows={fees.map((f) => ({ ...f, key: String(f.id), title: f.label }))} edit={() => edit} first={(f) => (f.fee == null ? "" : String(Number(f.fee)))}
    now={(f) => (f.fee != null ? money(f.fee) : perCredit != null ? `${money(perCredit * Number(f.credits))} by credits` : "None")} save={(f, v) => saveCourseFee(f.id, v)} />;
}
function Prerequisites({ rows, edit }: { rows: PrereqRow[]; edit: boolean }) {
  return <OneValue title="Prerequisites" head="Lowest grade point" field="Lowest grade point" hint="Empty: any pass" rows={rows.map((p) => ({ ...p, key: `${p.course_id}-${p.needs_course_id}`, title: `${p.course} needs ${p.needs}` }))} edit={(p) => edit && p.kind === "passed"} first={(p) => (p.min_point == null ? "" : String(Number(p.min_point)))}
    now={(p) => (p.kind === "taken" ? "Taken earlier or alongside" : p.min_point == null ? "Any pass" : num(p.min_point))} save={(p, v) => savePrereqGrade(p.course_id, p.needs_course_id, v)} />;
}

function OutsideList({ data }: { data: OutsideSetup }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const row = data.courses.find((c) => String(c.id) === open);
  return (
    <>
      <Records title="Outside courses on the list" named rows={data.courses} rowKey={(c) => String(c.id)} name={(c) => c.course_name} none="No courses on the list yet" page={12} open={open} onOpen={setOpen} right={data.can_edit && <Btn icon="new" onClick={() => setOpen("new")}>Add a course</Btn>}
        cols={[{ head: "Course", cell: (c) => `${c.course_code ? `${c.course_code} ` : ""}${c.course_name}`, lead: true }, { head: "Platform", cell: (c) => c.platform, width: "13%" }, { head: "Programme", cell: (c) => c.programme ?? "Every programme", width: "20%" }, { head: "Semester", cell: (c) => c.semester_no ?? "Any", align: "r", width: "11%" },
          { head: "Credits", cell: (c) => num(c.credits), align: "r", width: "9%" }, { head: "Registered", cell: (c) => c.registered || "", align: "r", width: "11%" }]} />
      <SidePanel open={!!open} onClose={() => setOpen(null)} title={row?.course_name ?? "Add an outside course"}>{open && <OutsideForm key={open} c={row ?? null} data={data} onDone={() => setOpen(null)} />}</SidePanel>
    </>
  );
}
function OutsideForm({ c, data, onDone }: { c: OutsideListRow | null; data: OutsideSetup; onDone: () => void }) {
  const blank: OutsideCourseInput = { programmeId: null, semesterNo: "", platform: "SWAYAM", courseName: "", provider: "", courseCode: "", link: "", credits: "" };
  const [f, setF] = useState<OutsideCourseInput>(c ? { programmeId: c.programme_id, semesterNo: c.semester_no == null ? "" : String(c.semester_no), platform: c.platform, courseName: c.course_name, provider: c.provider ?? "", courseCode: c.course_code ?? "", link: c.link ?? "", credits: num(c.credits) } : blank);
  const [sure, setSure] = useState(false);
  const { pending, run, problem, said } = useAct();
  const link = c?.link?.startsWith("https://") ? <a className="font-semibold underline" href={c.link} target="_blank" rel="noopener noreferrer">Open the course page</a> : null;
  if (c && !data.can_edit) return <Facts facts={[["Platform", c.platform], ["Offered by", c.provider], ["Course code", c.course_code], ["Programme", c.programme ?? "Every programme"], ["Semester", c.semester_no ?? "Any"], ["Credits", num(c.credits)], ["Registered", c.registered], ["Page", link]]} />;
  const box = (k: "courseName" | "provider" | "courseCode" | "link" | "credits" | "semesterNo", label: string, rest: React.ComponentProps<typeof Input> = {}) => <Fld label={label} htmlFor={`oc-${k}`}><Input id={`oc-${k}`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...rest} /></Fld>;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveOutsideCourse(c?.id ?? null, f), () => (c ? onDone() : setF(blank))); }}>
      {box("courseName", "Course name", { required: true, minLength: 2, maxLength: 200 })}
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Platform" htmlFor="oc-pl"><Select required id="oc-pl" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</Select></Fld>
        {box("credits", "Credits", { inputMode: "decimal" })}{box("provider", "Offered by", { maxLength: 120 })}{box("courseCode", "Course code", { maxLength: 40 })}
      </div>
      {box("link", "Link", { type: "url", maxLength: 400, placeholder: "https://" })}
      <Fld label="Programme" htmlFor="oc-pr"><Select id="oc-pr" value={f.programmeId ?? ""} onChange={(e) => setF({ ...f, programmeId: e.target.value ? Number(e.target.value) : null })}><option value="">Every programme</option>{data.programmes.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</Select></Fld>
      {box("semesterNo", "Semester", { inputMode: "numeric", placeholder: "Any" })}
      {link}
      {problem ? <Note ok={false}>{problem}</Note> : said && !c && !f.courseName && <Note ok>{said.text}</Note>}
      <div className="flex flex-wrap gap-2"><Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : c ? "Save changes" : "Add"}</Btn>{c && <Btn kind="danger" disabled={pending} onClick={() => setSure(true)}>Remove</Btn>}</div>
      {c && <ConfirmDialog open={sure} onClose={() => setSure(false)} title={`Remove ${c.course_name}?`} confirm="Remove" busy={pending} error={problem} onConfirm={() => run(() => removeOutsideCourse(c.id), onDone)} />}
    </form>
  );
}
