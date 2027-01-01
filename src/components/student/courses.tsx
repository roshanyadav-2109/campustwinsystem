"use client";
// Courses for a student, and semester registration for a parent (colleges and universities). Registering comes first while it is
// open; then this semester's subjects in one table, the electives to choose or rank, and tables for waiting lists, subjects to
// retake, outside courses and outside credits. Each table is there only when it has something in it or something can be done.
import { useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { BarList, Card, Columns, Filter, FilterBar } from "@/ui/parts";
import { PickMenu } from "@/ui/pick-menu";
import { Choices, ConfirmDialog, FactsRow, FactsTable, Icon, Insight, InsightRow, Pairs, SidePanel, Sign, StateButton } from "@/ui/kit";
import { chooseCourse, dropCourse } from "@/app/dashboard/courses/actions";
import { savePreferences } from "@/app/dashboard/courses/options-actions";
import { registerForSemester } from "@/app/dashboard/courses/semester-actions";
import { cancelRepeat, repeatCourse, withdrawCourse } from "@/app/dashboard/courses/repeat-actions";
import { creditCertificateLink, joinWaitlist, leaveWaitlist, signCreditCertificate, submitExternalCredit, withdrawExternalCredit } from "@/app/dashboard/courses/cbcs-actions";
import { dropOutsideCourse, registerOutsideCourse } from "@/app/dashboard/courses/outside-actions";
import { STUDENT_RULES } from "@/components/courses/how-registration-works";
import type { MyCourse } from "@/components/courses/courses";
import type { MyReg } from "@/components/courses/semester-registration";
import type { CourseChanges } from "@/components/courses/repeat-withdraw";
import type { CreditSummary, MyExternal, MyWait } from "@/components/courses/cbcs";
import type { MyOutside } from "@/components/courses/outside-courses";
import { FilePick } from "./file-pick";
import { day, Line, money, Notice, num, openLink, Records, State, useAct } from "./records";

type Subject = { key: string; pc: number; code: string; name: string; credits: number; type: string; status: string | null; elective: boolean; retake: boolean; core: boolean; course?: MyCourse; section?: string | null; reason?: string | null; from?: number };
const PLATFORMS = ["SWAYAM", "NPTEL", "MOOC", "Other"];
const WAIT: Record<string, string> = { promoted: "Got a seat", left: "You left", removed: "Removed by the office", lapsed: "Couldn't be given" };
const left = (c: MyCourse) => (c.seats == null ? null : Math.max(c.seats - c.used, 0));

export type StudentCoursesProps = {
  /** specialisation and language, where the programme has them */ choices?: React.ReactNode;
  title: string; semesterId: number; semesterNo: number | null; studentId: number; /** a parent with several children */ family: { id: number; name: string }[]; parent: boolean; today: string;
  reg: MyReg | null; courses: MyCourse[]; mode: "choose" | "preference"; prefs: Record<string, number[]>; allotted: boolean; rejected: { course: string; reason: string | null }[];
  changes: CourseChanges | null; waits: MyWait[]; outside: MyOutside | null; external: MyExternal[]; summary: CreditSummary; /** credits of the semesters whose results are out */ past: { no: number; earned: number; registered: number }[];
  attendance: { name: string; pct: number; attended: number; held: number; short: boolean }[]; work: { due: number; next: string | null; day: string | null } | null;
};

export function StudentCourses(p: StudentCoursesProps) {
  const { semesterId, studentId, reg, changes, outside } = p;
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const [term, setTerm] = useState("now"); // the semester picked in the credits block
  const [why, setWhy] = useState("");
  const [retake, setRetake] = useState<CourseChanges["options"][number] | null>(null);
  const [pick, setPick] = useState(0);
  const emptyOut = { platform: "SWAYAM", courseName: "", provider: "", courseCode: "", link: "", credits: "" };
  const [out, setOut] = useState(emptyOut);
  const emptyDone = { platform: "SWAYAM", courseName: "", provider: "", courseCode: "", credits: "", grade: "", completedOn: "" };
  const [done, setDone] = useState(emptyDone);
  const [regId, setRegId] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  // the question before a place or a subject is given up
  const [ask, setAsk] = useState<{ title: string; yes: string; then: () => void } | null>(null);
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); setWhy(""); setOpen(k); };
  const shut = () => setOpen(null);

  const toRegister = !!reg && (reg.status === "open" || reg.status === "held");
  const locked = reg?.status === "approved";
  const canWithdraw = !!changes?.withdraw_until && (!changes.add_drop_until || changes.today > changes.add_drop_until) && changes.today <= changes.withdraw_until;
  const mayChange = p.parent || !toRegister; // a student changes subjects only after registering

  // one list of this semester's subjects: the programme's own, the chosen electives and the retakes
  const inChanges = new Map((changes?.registered ?? []).map((r) => [r.pc, r]));
  const own: Subject[] = p.courses.filter((c) => !c.group || c.status).map((c) => {
    const r = inChanges.get(c.id);
    return { key: `s${c.id}`, pc: c.id, code: c.code, name: c.name, credits: Number(c.credits), type: c.group ?? "Core", status: r?.status ?? c.status, elective: !!c.group, retake: !!r?.repeat, core: !c.group, course: c, section: r?.section, reason: r?.reason };
  });
  const listed = new Set(own.map((s) => s.pc));
  const subjects = [...own, ...(changes?.registered ?? []).filter((r) => !listed.has(r.pc)).map((r): Subject => ({ key: `s${r.pc}`, pc: r.pc, code: r.code, name: r.name, credits: Number(r.credits), type: r.repeat ? `Retake, semester ${r.semester_no}` : r.core ? "Core" : "Elective",
    status: r.status, elective: !r.core, retake: r.repeat, core: r.core, section: r.section, reason: r.reason }))];
  const credits = subjects.filter((s) => s.status && s.status !== "withdrawn").reduce((n, s) => n + s.credits, 0);
  const groups = [...new Set(p.courses.filter((c) => c.group).map((c) => c.group!))];
  const settled = (g: string) => p.courses.some((c) => c.group === g && c.status);
  const toRank = p.mode === "preference" && !toRegister ? groups.filter((g) => !settled(g)) : [];
  const options = toRegister ? [] : p.mode === "choose" ? p.courses.filter((c) => c.group && (!locked || !settled(c.group))) : [];
  const chosen = groups.filter((g) => settled(g) || (p.mode === "preference" && (p.prefs[g]?.length ?? 0) > 0)).length;
  const retakes = mayChange && changes?.redo ? changes.options : [];

  const subjectState = (s: Subject, full?: boolean) => {
    const pay = s.course?.pay;
    if (s.status && pay?.state === "provisional") return <State kind="act" word={`Pay ${money(pay.amount ?? 0)}${pay.due ? ` by ${day(pay.due)}` : ""}`} />;
    return s.status === "approved" ? <State kind="ok" word="Approved" full={full} /> : s.status === "withdrawn" ? <State kind="word" word="Withdrawn" /> : s.status ? <State kind="word" word={reg ? "Waiting for approval" : "Registered"} /> : <State kind="word" word="Not registered" />;
  };
  const choose = (c: MyCourse) => {
    if (c.status) return c.status !== "approved" && !locked ? <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => setAsk({ title: `Drop ${c.name}?`, yes: "Drop", then: () => act.run(() => dropCourse(semesterId, studentId, c.id)) })}>Drop</Button> : null;
    if (c.waitPlace || locked) return null;
    return c.seats != null && c.used >= c.seats
      ? <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => act.run(() => joinWaitlist(semesterId, studentId, c.id))}>Join waiting list</Button>
      : <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => act.run(() => chooseCourse(semesterId, studentId, c.id))}>Choose</Button>;
  };
  const optionState = (c: MyCourse) => c.status === "approved" ? <State kind="ok" word="Approved" /> : c.status ? <State kind="ok" word="Chosen" /> : c.waitPlace ? `Place ${c.waitPlace} on the waiting list` : c.clash ? <State kind="act" word="Clashes" /> : c.seats == null ? "Open" : left(c) ? `${left(c)} left` : "Full";

  const problem = act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>;
  const state = act.pending ? "working" as const : act.problem ? "failed" as const : "ready" as const;
  const taken = new Set((outside?.mine ?? []).map((m) => m.outside_course_id).filter((x): x is number => x != null));
  const choices = (outside?.list ?? []).filter((c) => !taken.has(c.id));
  const canAdd = !!outside?.open && (outside.rule === "list" ? choices.length > 0 : outside.rule === "free");
  const reportable = (outside?.mine ?? []).filter((m) => !m.report || m.report === "rejected");
  const reportState = (r: string | null, full?: boolean) => r === "approved" ? <State kind="ok" word="Done" full={full} /> : r === "pending" ? <State kind="word" word="With the office" /> : r === "rejected" ? <State kind="act" word="Report again" /> : <State kind="word" word="Mark as completed" />;
  const creditState = (r: MyExternal, full?: boolean) => r.status === "approved" ? <State kind="ok" word="Approved" full={full} /> : r.status === "pending" ? <State kind="word" word="With the office" /> : <State kind="no" word="Declined" full={full} />;

  const panel = (() => {
    if (!open) return null;
    const id = Number(open.slice(1));
    if (open === "rules") return { title: p.parent ? "What students are told" : "How registration works", body: <dl className="space-y-4">{STUDENT_RULES.map(([k, v]) => <div key={k}><dt className="font-semibold">{k}</dt><dd className="mt-1">{v}</dd></div>)}</dl> };
    if (open === "outside") return {
      title: "Register an outside course",
      body: outside?.rule === "list" ? (
        <><Field label="Course" htmlFor="out-pick"><Select id="out-pick" required value={pick || ""} onChange={(e) => setPick(Number(e.target.value))}>
          <option value="">Choose</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.course_name}, {c.platform}{c.course_code ? `, ${c.course_code}` : ""}{c.credits != null ? `, ${num(c.credits)} credits` : ""}</option>)}</Select></Field>{problem}</>
      ) : (
        <div className="space-y-5">
          <Choices label="Platform" options={PLATFORMS.map((x) => ({ value: x, label: x }))} value={out.platform} onChange={([v]) => setOut({ ...out, platform: v })} />
          <Field label="Course name" htmlFor="out-name"><Input id="out-name" required maxLength={200} value={out.courseName} onChange={(e) => setOut({ ...out, courseName: e.target.value })} /></Field>
          <Field label="Offered by" htmlFor="out-by"><Input id="out-by" maxLength={120} value={out.provider} onChange={(e) => setOut({ ...out, provider: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Course code" htmlFor="out-code"><Input id="out-code" maxLength={40} value={out.courseCode} onChange={(e) => setOut({ ...out, courseCode: e.target.value })} /></Field>
            <Field label="Credits" htmlFor="out-cr"><Input id="out-cr" inputMode="decimal" value={out.credits} onChange={(e) => setOut({ ...out, credits: e.target.value })} /></Field>
          </div>
          <Field label="Link" htmlFor="out-link"><Input id="out-link" type="url" maxLength={400} value={out.link} onChange={(e) => setOut({ ...out, link: e.target.value })} /></Field>
          {problem}
        </div>
      ),
      foot: <StateButton state={state} ready="Register" working="Registering" done="Registered" disabled={outside?.rule === "list" ? !pick : out.courseName.trim().length < 2}
        onClick={() => act.run(() => registerOutsideCourse(semesterId, studentId, outside?.rule === "list" ? pick : null, outside?.rule === "list" ? null : out), () => { setPick(0); setOut(emptyOut); shut(); })} />,
    };
    if (open === "finished") return {
      title: "Add a finished course",
      body: (
        <div className="space-y-5">
          {reportable.length > 0 && <Field label="Registered course" htmlFor="done-reg"><Select id="done-reg" value={regId ?? ""} onChange={(e) => {
            const g = reportable.find((x) => x.id === Number(e.target.value)); setRegId(g?.id ?? null);
            if (g) setDone({ ...done, platform: g.platform, courseName: g.course_name, provider: g.provider ?? "", courseCode: g.course_code ?? "", credits: g.credits == null ? done.credits : num(g.credits) });
          }}><option value="">Not one I registered</option>{reportable.map((g) => <option key={g.id} value={g.id}>{g.course_name}, {g.platform}</option>)}</Select></Field>}
          <Choices label="Platform" options={PLATFORMS.map((x) => ({ value: x, label: x }))} value={done.platform} onChange={([v]) => setDone({ ...done, platform: v })} />
          <Field label="Course name" htmlFor="done-name"><Input id="done-name" required value={done.courseName} onChange={(e) => setDone({ ...done, courseName: e.target.value })} /></Field>
          <Field label="Offered by" htmlFor="done-by"><Input id="done-by" value={done.provider} onChange={(e) => setDone({ ...done, provider: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Course code" htmlFor="done-code"><Input id="done-code" value={done.courseCode} onChange={(e) => setDone({ ...done, courseCode: e.target.value })} /></Field>
            <Field label="Credits" htmlFor="done-cr"><Input id="done-cr" required inputMode="decimal" value={done.credits} onChange={(e) => setDone({ ...done, credits: e.target.value })} /></Field>
            <Field label="Grade" htmlFor="done-gr"><Input id="done-gr" value={done.grade} onChange={(e) => setDone({ ...done, grade: e.target.value })} /></Field>
            <Field label="Completed on" htmlFor="done-on"><Input id="done-on" required type="date" value={done.completedOn} onChange={(e) => setDone({ ...done, completedOn: e.target.value })} /></Field>
          </div>
          <Field label="Certificate" hint="PDF, JPG or PNG"><FilePick label="Certificate" required file={file} onPick={setFile} accept="application/pdf,image/jpeg,image/png" disabled={act.pending} /></Field>
          {problem}
        </div>
      ),
      foot: <StateButton state={state} ready="Send for approval" working="Sending" done="Sent" disabled={!file || !done.courseName.trim() || !done.credits || !done.completedOn} onClick={() => file && act.run(async () => {
        const s = await signCreditCertificate(studentId, file.type, file.size);
        if (!s.ok) return s;
        const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
        if (!put.ok) return { ok: false, error: "Upload failed. Please try again." };
        return submitExternalCredit(studentId, { ...done, fileKey: s.key, registrationId: regId });
      }, () => { setDone(emptyDone); setFile(null); setRegId(null); shut(); })} />,
    };
    if (open[0] === "s") {
      const s = subjects.find((x) => x.key === open);
      if (!s) return null;
      const c = s.course, active = !!s.status && s.status !== "withdrawn";
      const drop = mayChange && active && s.elective && !s.retake && s.status !== "approved" && !locked && p.mode === "choose" && !!c;
      const stopRetake = mayChange && s.retake && s.status === "registered";
      const withdraw = mayChange && canWithdraw && active && (!s.core || s.retake || !!changes?.withdraw_core);
      return {
        title: s.name,
        body: (
          <>
            <FactsTable facts={[["Code", s.code], ["Credits", num(s.credits)], ["Type", s.type], ["Status", subjectState(s, true)], ["Class", s.section], ["Needs", c?.needs], ["Clashes with", c?.clash], ["Fee", s.status && c?.pay?.state === "confirmed" && "Paid"], ["Reason", s.status === "withdrawn" && s.reason],
              ["Withdraw", canWithdraw && active && (withdraw ? `By ${day(changes?.withdraw_until)}` : "Through the office")]]} />
            {withdraw && <div className="mt-6"><Field label={p.parent ? "Why the student is withdrawing" : "Why are you withdrawing?"} hint="The grade card will show W, with no credits." htmlFor="wd-why"><Textarea id="wd-why" required rows={2} value={why} onChange={(e) => setWhy(e.target.value)} /></Field></div>}
            {problem}
          </>
        ),
        foot: drop || stopRetake || withdraw ? (
          <div className="flex flex-wrap gap-2">
            {withdraw && <StateButton state={state} ready="Withdraw" working="Withdrawing" done="Withdrawn" disabled={why.trim().length < 3} onClick={() => act.run(() => withdrawCourse(semesterId, studentId, s.pc, why), shut)} />}
            {drop && <Button variant="subtle" disabled={act.pending} onClick={() => setAsk({ title: `Drop ${s.name}?`, yes: "Drop", then: () => act.run(() => dropCourse(semesterId, studentId, s.pc), shut) })}>Drop this subject</Button>}
            {stopRetake && <Button variant="subtle" disabled={act.pending} onClick={() => setAsk({ title: `Cancel the retake of ${s.name}?`, yes: "Cancel the retake", then: () => act.run(() => cancelRepeat(semesterId, studentId, s.pc), shut) })}>Cancel the retake</Button>}
          </div>
        ) : undefined,
      };
    }
    if (open[0] === "e") {
      const c = p.courses.find((x) => x.id === id);
      return c ? { title: c.name, body: <><FactsTable facts={[["Code", c.code], ["Choose one from", c.group], ["Credits", num(c.credits)], ["Seats left", left(c)], ["Status", optionState(c)], ["Needs", c.needs], ["Clashes with", c.clash]]} />{problem}</>, foot: choose(c) ?? undefined } : null;
    }
    if (open[0] === "o") {
      const m = outside?.mine.find((x) => x.id === id);
      return m ? {
        title: m.course_name,
        body: <><FactsTable facts={[["Platform", m.platform], ["Offered by", m.provider], ["Code", m.course_code], ["Credits", num(m.credits)], ["Compulsory", m.required && "Yes"], ["Report", reportState(m.report, true)], ["Link", m.link && <a href={m.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">Open the course</a>]]} />{problem}</>,
        foot: !m.required && !m.report && outside?.open && m.semester_id === semesterId ? <Button variant="subtle" disabled={act.pending} onClick={() => setAsk({ title: `Drop ${m.course_name}?`, yes: "Drop", then: () => act.run(() => dropOutsideCourse(m.id), shut) })}>Drop this course</Button> : undefined,
      } : null;
    }
    const r = p.external.find((x) => `x${x.id}` === open);
    return r ? {
      title: r.course_name,
      body: <><FactsTable facts={[["Platform", r.platform], ["Offered by", r.provider], ["Credits", num(r.credits)], ["Grade", r.grade], ["Completed on", day(r.completed_on)], ["Status", creditState(r, true)], ["Why", r.status !== "approved" && r.note]]} />{problem}</>,
      foot: r.has_file || r.status === "pending" ? (
        <div className="flex flex-wrap gap-2">
          {r.has_file && <Button variant="subtle" disabled={act.pending} onClick={() => { const go = openLink(() => creditCertificateLink(r.id)); act.make(() => go); }}>Open certificate</Button>}
          {r.status === "pending" && <Button variant="ghost" disabled={act.pending} onClick={() => setAsk({ title: `Withdraw ${r.course_name}?`, yes: "Withdraw", then: () => act.run(() => withdrawExternalCredit(r.id), shut) })}>Withdraw</Button>}
        </div>
      ) : undefined,
    } : null;
  })();

  const late = !!reg?.closes && p.today > reg.closes;
  // credits by semester: what each finished semester gave, and what this one carries until its results are out
  const terms = [...p.past.filter((x) => x.no !== p.semesterNo).map((x) => ({ key: String(x.no), n: x.earned, of: x.registered, now: false })), ...(credits > 0 ? [{ key: "now", n: credits, of: credits, now: true }] : [])];
  const chosenTerm = terms.find((x) => x.key === term);
  const termName = (k: string) => (k === "now" ? (p.semesterNo ? `Semester ${p.semesterNo}` : "This semester") : `Semester ${k}`);
  const insights = toRegister ? [] : [
    (reg || credits > 0) && (
      <Insight key="credits" title="Credits" figure={num(chosenTerm ? chosenTerm.n : p.summary?.total ?? credits)}
        word={!chosenTerm ? "earned so far" : chosenTerm.now ? "being studied" : chosenTerm.n < chosenTerm.of ? `earned, ${num(chosenTerm.of - chosenTerm.n)} still to clear` : "earned"}
        right={terms.length > 1 && <PickMenu label="Semester" value={chosenTerm ? term : "all"} onChange={setTerm} options={[...[...terms].reverse().map((x) => ({ value: x.key, label: termName(x.key) })), { value: "all", label: "All semesters" }]} />}>
        {terms.length > 1 && <Columns label="Credits by semester" values height={76} format={(n) => (Number.isInteger(n) ? String(n) : n.toFixed(1))} highlight={chosenTerm?.key}
          items={terms.map((x) => ({ key: x.key, label: x.now ? String(p.semesterNo ?? "Now") : x.key, value: x.n, tip: `${termName(x.key)}: ${num(x.n)} ${x.now ? "being studied" : `of ${num(x.of)} earned`}` }))} />}
        {p.summary && Number(p.summary.external) > 0 && !chosenTerm && <p>{num(p.summary.external)} of these from outside courses</p>}
      </Insight>
    ),
    reg && (
      <Insight key="reg" title="Registration" good={locked} figure={<span className="kc-ins-say">{locked && <Sign kind="ok" size={26} />}{locked ? "Approved" : "Waiting"}</span>} word={locked ? undefined : "for approval"}>
        <Pairs rows={[["Registered", day(reg.registered_at)], ["Approved", locked && <span className="kc-ok-word">{day(reg.approved_at)}</span>], ["Late fee", reg.late && reg.late_fine ? `${money(reg.late_fine)}${reg.fine_charged ? ", in Fees" : ""}` : null], ["By", reg.approved_by],
          ["Electives", groups.length > 0 && `${chosen}/${groups.length}`], ["Change until", !locked && groups.length > 0 && day(reg.add_drop_until)]]} />
      </Insight>
    ),
    p.attendance.length > 0 && (
      <Insight key="att" title="Attendance by subject" href="/dashboard/lectures">
        <div><BarList label="Attendance by subject" max={100} limit={6} items={[...p.attendance].sort((a, b) => a.pct - b.pct).map((a) => ({ key: a.name, label: a.name, value: a.pct, text: `${Math.floor(a.pct)}%`, color: a.short ? "var(--k-alert)" : undefined, note: `${a.name}: ${a.attended}/${a.held} classes` }))} /></div>
      </Insight>
    ),
    p.work && p.work.due > 0 && (
      <Insight key="work" title="To hand in" href="/dashboard/homework" figure={p.work.due} word={p.work.due === 1 ? "assignment" : "assignments"}>
        {p.work.day && <><p>Next, {day(p.work.day)}</p><p className="truncate" title={p.work.next ?? ""}>{p.work.next}</p></>}
      </Insight>
    ),
  ].filter(Boolean);
  const nothing = p.parent && !reg && !subjects.length && !retakes.length;

  return (
    <div>
      <PageHeader title={p.title} actions={<>
        {!p.parent && (reg?.status === "registered" || locked) && <Button variant="subtle" onClick={() => { window.location.href = "?slip=1"; }}><Icon name="printer" size={18} />Registration slip</Button>}
        <Button variant="subtle" aria-expanded={open === "rules"} onClick={() => show("rules")}>How registration works</Button>
      </>} />
      {p.family.length > 1 && <FilterBar label="Child"><Filter label="Student" items={p.family.map((k) => ({ href: `?child=${k.id}`, label: k.name, active: k.id === studentId }))} /></FilterBar>}
      {p.rejected.map((r, i) => <Line key={i} bad>{r.course} was not approved{r.reason ? `: ${r.reason}` : ""}. Choose again.</Line>)}
      {nothing && <p>Registration isn&apos;t open right now</p>}

      {toRegister && reg && (
        <div className="mb-9">
          <Card title={`Register for semester ${reg.semester_no}`}>
            <FactsTable facts={[["Opens", reg.opens && p.today < reg.opens && day(reg.opens)], ["Last day", day(reg.closes)], ["Late until", day(reg.late_until)], ["Late fee", reg.late_until && reg.fine ? `${money(reg.fine)}, billed in Fees` : null], ["Status", reg.status === "held" && <State kind="act" word="On hold" />]]} />
            {(reg.blockers ?? []).length > 0 && <div className="mt-5 space-y-2">{reg.blockers!.map((b, i) => <p key={i} className="kc-warn"><Icon name="warning-circle" size={18} />{b}</p>)}</div>}
            {!open && problem}
            <StateButton className="mt-6" state={!open ? state : "ready"} ready={late && reg.fine ? `Register, late fee ${money(reg.fine)}` : "Register"} working="Registering" done="Registered" disabled={(reg.blockers ?? []).length > 0} onClick={() => act.run(() => registerForSemester(studentId, semesterId))} />
          </Card>
        </div>
      )}
      {p.choices}
      {insights.length > 1 ? <InsightRow>{insights}</InsightRow> : !toRegister && (reg || credits > 0) && <FactsRow facts={[["Semester", reg?.semester_no ?? p.semesterNo], ["Credits", credits > 0 && num(credits)], ["Registered", reg && day(reg.registered_at)], ["Approval", reg && (locked ? <State kind="ok" word="Approved" full /> : "Waiting")], ["Late fee", reg?.late && reg.late_fine ? money(reg.late_fine) : null], ["Earned here", p.summary && num(p.summary.earned)]]} />}
      {!open && !toRegister && act.problem && <Line bad>{act.problem}</Line>}

      {options.length > 0 && (
        <Records title="Choose your electives" named rows={options} rowKey={(c) => `e${c.id}`} name={(c) => c.name} none="" page={40} open={open} onOpen={show}
          cols={[
            { head: "Choose one from", cell: (c) => c.group, width: "18%" },
            { head: "Subject", cell: (c) => c.name, lead: true },
            { head: "Code", cell: (c) => c.code, width: "12%" },
            { head: "Credits", cell: (c) => num(c.credits), align: "c", width: "9%" },
            { head: "Needs", cell: (c) => c.needs, width: "15%" },
            { head: "Seats", cell: (c) => optionState(c), width: "16%" },
          ]}
          act={locked ? undefined : { head: "Your choice", cell: choose, width: "16%" }} />
      )}
      {toRank.map((g) => <Rank key={g} group={g} courses={p.courses.filter((c) => c.group === g)} saved={p.prefs[g] ?? []} semesterId={semesterId} studentId={studentId} closed={locked || p.allotted} />)}
      {subjects.length > 0 && (
        <Records title={toRegister ? "Subjects you will get" : "Subjects this semester"} named rows={subjects} rowKey={(s) => s.key} name={(s) => s.name} none="" page={16} open={open} onOpen={show}
          cols={[
            { head: "Subject", cell: (s) => s.name, lead: true },
            { head: "Code", cell: (s) => s.code, width: "15%" },
            { head: "Credits", cell: (s) => num(s.credits), align: "c", width: "10%" },
            { head: "Type", cell: (s) => s.type, width: "22%" },
            { head: "Status", cell: (s) => subjectState(s), align: "c", width: "20%" },
          ]} />
      )}
      {p.waits.length > 0 && (
        <Records title="Waiting lists" named rows={p.waits} rowKey={(w) => `w${w.id}`} name={(w) => w.name} none=""
          cols={[
            { head: "Subject", cell: (w) => w.name, lead: true },
            { head: "Code", cell: (w) => w.code, width: "15%" },
            { head: "Your place", cell: (w) => w.status === "waiting" && `${w.place}/${w.waiting}`, width: "15%" },
            { head: "Status", cell: (w) => w.status === "waiting" ? "Waiting" : w.status === "promoted" ? <State kind="ok" word={WAIT.promoted} full /> : `${WAIT[w.status] ?? w.status}${w.note ? `, ${w.note}` : ""}`, width: "26%" },
          ]}
          act={p.waits.some((w) => w.status === "waiting") ? { head: "Change", width: "16%", cell: (w) => w.status === "waiting" && <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => setAsk({ title: `Leave the waiting list for ${w.name}?`, yes: "Leave the list", then: () => act.run(() => leaveWaitlist(w.id)) })}>Leave the list</Button> } : undefined} />
      )}
      {retakes.length > 0 && changes && (
        <Records title="Subjects not yet passed" named rows={retakes} rowKey={(o) => `t${o.pc}`} name={(o) => o.name} none=""
          cols={[
            { head: "Subject", cell: (o) => o.name, lead: true },
            { head: "Code", cell: (o) => o.code, width: "15%" },
            { head: "Semester", cell: (o) => o.semester_no, align: "c", width: "10%" },
            { head: "Last grade", cell: (o) => <b className="text-down">{o.grade === "W" ? "Withdrawn" : o.grade === "Ab" ? "Absent" : o.grade}</b>, align: "c", width: "12%" },
            { head: changes.max_attempts ? `Attempts, at most ${changes.max_attempts}` : "Attempts", cell: (o) => o.attempts, align: "c", width: "14%" },
          ]}
          act={{ head: "Take it again", width: "24%", cell: (o) => o.in_supp ? "In a supplementary exam" : !o.this_half ? changes.kind === "odd" ? "Taught in even semesters" : changes.kind === "even" || changes.kind === "summer" ? "Taught in odd semesters" : "Not taught now" : <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => setRetake(o)}>Retake</Button> }} />
      )}
      {outside && (outside.rule !== "report" || outside.mine.length > 0) && (
        <Records title="Outside courses" named rows={outside.mine} rowKey={(m) => `o${m.id}`} name={(m) => m.course_name} none={outside.rule === "all" ? "No outside courses to take right now" : "None registered yet"} open={open} onOpen={show}
          right={canAdd && <Button size="sm" variant="subtle" aria-expanded={open === "outside"} onClick={() => show("outside")}>Register a course</Button>}
          cols={[
            { head: "Course", cell: (m) => m.course_name, lead: true },
            { head: "Platform", cell: (m) => m.platform, width: "15%" },
            { head: "Credits", cell: (m) => num(m.credits), align: "c", width: "10%" },
            { head: "Compulsory", cell: (m) => (m.required ? "Yes" : "No"), width: "13%" },
            { head: "Report", cell: (m) => reportState(m.report), align: "c", width: "22%" },
          ]} />
      )}
      {!p.parent && (
        <Records title="Outside credits" named rows={p.external} rowKey={(r) => `x${r.id}`} name={(r) => r.course_name} none="No online courses added yet" open={open} onOpen={show}
          right={<Button size="sm" variant="subtle" aria-expanded={open === "finished"} onClick={() => show("finished")}>Add a finished course</Button>}
          cols={[
            { head: "Course", cell: (r) => r.course_name, lead: true },
            { head: "Platform", cell: (r) => r.platform, width: "15%" },
            { head: "Credits", cell: (r) => num(r.credits), align: "c", width: "10%" },
            { head: "Completed on", cell: (r) => day(r.completed_on), width: "18%" },
            { head: "Status", cell: (r) => creditState(r), align: "c", width: "18%" },
          ]} />
      )}

      <SidePanel open={!!panel} title={panel?.title ?? ""} onClose={() => show(null)} foot={panel && "foot" in panel ? panel.foot : undefined}>{panel?.body}</SidePanel>
      <ConfirmDialog open={!!retake} title={`Retake ${retake?.name ?? ""}?`} confirm="Retake" keep="Go back" onClose={() => setRetake(null)} onConfirm={() => { const o = retake!; setRetake(null); act.run(() => repeatCourse(semesterId, studentId, o.pc)); }}>
        <p>{changes?.repeat_fee ? `Fee ${money(changes.repeat_fee)}` : p.parent ? "The student joins a junior class for it." : "You join a junior class for it."}</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!ask} title={ask?.title ?? ""} confirm={ask?.yes ?? ""} keep="Keep it" onClose={() => setAsk(null)} onConfirm={() => { const yes = ask?.then; setAsk(null); yes?.(); }} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// Electives by preference: tick what you would take and put the best first; the office allots seats from the rankings.
function Rank({ group, courses, saved, semesterId, studentId, closed }: { group: string; courses: MyCourse[]; saved: number[]; semesterId: number; studentId: number; closed: boolean }) {
  const act = useAct();
  const [order, setOrder] = useState<number[]>(() => [...saved.filter((id) => courses.some((c) => c.id === id)), ...courses.map((c) => c.id).filter((id) => !saved.includes(id))]);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(saved.length ? saved : courses.map((c) => c.id)));
  const by = new Map(courses.map((c) => [c.id, c]));
  const move = (i: number, d: number) => setOrder((o) => { const n = [...o], j = i + d; if (j < 0 || j >= n.length) return o; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const ranked = order.filter((id) => picked.has(id));
  const same = ranked.length === saved.length && ranked.every((id, i) => id === saved[i]);
  return (
    <section aria-label={`Rank ${group}`} className="mt-9">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="t-h2">Rank {group}, best first</h2>
        <div className="ml-auto">{closed ? <span>Seats are allotted</span> : same ? <State kind="ok" word="Saved" full /> : null}</div>
      </div>
      <div className="overflow-x-auto">
        <table className="kc-table w-full text-left">
          <thead><tr><th className="w-20 text-center">Rank</th>{!closed && <th className="w-28 text-center">I would take it</th>}<th>Subject</th><th className="w-32">Code</th><th className="w-24 text-center">Credits</th><th className="w-24 text-center">Seats</th><th>Needs</th>{!closed && <th className="w-28 text-center">Move</th>}</tr></thead>
          <tbody>{order.map((id, i) => { const c = by.get(id)!, on = picked.has(id); return (
            <tr key={id}>
              <td className="text-center tabular">{on ? ranked.indexOf(id) + 1 : ""}</td>
              {!closed && <td className="text-center"><input type="checkbox" aria-label={`I would take ${c.name}`} checked={on} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(id); else n.delete(id); return n; })} /></td>}
              <td>{c.name}</td><td>{c.code}</td><td className="text-center tabular">{num(c.credits)}</td><td className="text-center tabular">{c.seats}</td><td>{c.needs}</td>
              {!closed && <td className="whitespace-nowrap text-center">
                <button type="button" className="ct-icon-btn" aria-label={`Move ${c.name} up`} title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="arrow-up" size={16} /></button>
                <button type="button" className="ct-icon-btn" aria-label={`Move ${c.name} down`} title="Move down" disabled={i === order.length - 1} onClick={() => move(i, 1)}><Icon name="arrow-down" size={16} /></button></td>}
            </tr>); })}</tbody>
        </table>
      </div>
      {!closed && <StateButton className="mt-4" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Save ranking" working="Saving" done="Saved" disabled={!ranked.length || (same && saved.length > 0)} onClick={() => act.run(() => savePreferences(semesterId, studentId, group, ranked), undefined, "Ranking saved")} />}
      {act.problem && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{act.problem}</p>}
      <Notice said={act.said} onClose={act.hush} />
    </section>
  );
}
