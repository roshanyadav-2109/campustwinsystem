"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { saveOutsideRule, saveOutsideCourse, removeOutsideCourse, registerOutsideCourse, dropOutsideCourse, type OutsideRule, type OutsideCourseInput } from "@/app/dashboard/courses/outside-actions";

// Outside courses (SWAYAM, NPTEL, MOOCs) at course registration (0870). Colleges and universities only.
// Desk: the rule (institution, optional per programme) and the prescribed list; the students registered.
// Student: register from the list or freely; compulsory ones appear by themselves; report on finishing (Outside credits).
type Msg = { ok: boolean; text: string } | null;
function useAct() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, setMsg, pending, run };
}
const Note = ({ m }: { m: Msg }) => (m ? <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span> : null);
const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-1.5";
const PLATFORMS = ["SWAYAM", "NPTEL", "MOOC", "Other"];
export const RULES: { v: OutsideRule; label: string; hint: string }[] = [
  { v: "report", label: "Report after finishing only", hint: "No registration. Students report a finished course with its certificate." },
  { v: "list", label: "Choose from the list", hint: "Students register for courses from your list only." },
  { v: "all", label: "All compulsory", hint: "Every course on the list for the student's programme and semester is on their registration." },
  { v: "free", label: "Free choice", hint: "No list. Students register any outside course." },
];
const ruleLabel = (r: string) => RULES.find((x) => x.v === r)?.label ?? r;
const num = (v: number | string | null | undefined) => (v == null ? "" : String(Number(v)));

// ---------- desk: setup ----------
export type OutsideListRow = { id: number; programme_id: number | null; programme: string | null; semester_no: number | null; platform: string; course_name: string;
  provider: string | null; course_code: string | null; link: string | null; credits: number | null; registered: number };
export type OutsideSetup = { rule: OutsideRule; can_edit: boolean; programmes: { id: number; code: string; name: string; rule: OutsideRule | null }[]; courses: OutsideListRow[] };

export function OutsideCoursesSetup({ data }: { data: OutsideSetup }) {
  const { msg, pending, run } = useAct();
  const edit = data.can_edit;
  const [rule, setRule] = useState<OutsideRule>(data.rule);
  const [showProgs, setShowProgs] = useState(data.programmes.some((p) => p.rule));
  const blank: OutsideCourseInput = { programmeId: null, semesterNo: "", platform: "SWAYAM", courseName: "", provider: "", courseCode: "", link: "", credits: "" };
  const [f, setF] = useState(blank);
  const [adding, setAdding] = useState(false);
  const listUsed = rule === "list" || rule === "all" || data.programmes.some((p) => p.rule === "list" || p.rule === "all");
  return (
    <Card>
      <CardHeader title="Outside courses (SWAYAM, NPTEL, MOOC)" action={<Note m={msg} />} />
      <CardBody className="space-y-3 text-[13px]">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-64">Rule<Select className="mt-1" required disabled={!edit} value={rule} onChange={(e) => setRule(e.target.value as OutsideRule)}>
            {RULES.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}</Select></label>
          {edit && <Button size="sm" disabled={pending || rule === data.rule} onClick={() => run(() => saveOutsideRule(rule, null))}>Save rule</Button>}
        </div>
        <p className="text-ink-500">{RULES.find((r) => r.v === rule)?.hint} Finished courses are always reported under Outside credits. UGC allows up to 40% of a semester&apos;s credits through SWAYAM.</p>
        {data.programmes.length > 0 && (showProgs
          ? <div className="overflow-x-auto"><table className="w-full min-w-[28rem]"><thead className="text-left text-ink-500"><tr><th className={TH}>Programme</th><th className={TH}>Rule</th></tr></thead>
            <tbody>{data.programmes.map((p) => <ProgrammeRule key={p.id} p={p} edit={edit} institution={data.rule} />)}</tbody></table></div>
          : <button type="button" className="text-[#2a5ee0] hover:underline" onClick={() => setShowProgs(true)}>A different rule for some programmes</button>)}
        {listUsed && <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between"><p className="font-medium text-ink-900">The list ({data.courses.length})</p>
            {edit && !adding && <Button size="sm" variant="subtle" onClick={() => setAdding(true)}>Add a course</Button>}</div>
          {edit && adding && <form className="grid gap-2 rounded-md border border-hair p-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); run(() => saveOutsideCourse(null, f), () => setF(blank)); }}>
            <CourseFields f={f} setF={setF} programmes={data.programmes} />
            <div className="flex items-end gap-2 sm:col-span-4">
              <Button size="sm" type="submit" disabled={pending}>Add</Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => { setAdding(false); setF(blank); }}>Close</Button>
            </div>
          </form>}
          {data.courses.length > 0 ? <div className="overflow-x-auto"><table className="w-full min-w-[40rem]"><thead className="text-left text-ink-500"><tr>
            <th className={TH}>Course</th><th className={TH}>Platform</th><th className={TH}>Programme</th><th className={TH}>Sem</th><th className={`${TH} text-right`}>Credits</th><th className={`${TH} text-right`}>Registered</th><th /></tr></thead>
            <tbody>{data.courses.map((c) => <ListLine key={c.id} c={c} edit={edit} programmes={data.programmes} />)}</tbody></table></div>
            : <p className="text-ink-500">No courses on the list yet.</p>}
        </div>}
      </CardBody>
    </Card>
  );
}
function CourseFields({ f, setF, programmes }: { f: OutsideCourseInput; setF: (f: OutsideCourseInput) => void; programmes: OutsideSetup["programmes"] }) {
  return <>
    <label>Platform<Select className="mt-1" required value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</Select></label>
    <label className="sm:col-span-2">Course name<Input className="mt-1" required minLength={2} maxLength={200} value={f.courseName} onChange={(e) => setF({ ...f, courseName: e.target.value })} /></label>
    <label>Offered by<Input className="mt-1" maxLength={120} placeholder="For example IIT Madras" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></label>
    <label>Course code<Input className="mt-1" maxLength={40} value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} /></label>
    <label className="sm:col-span-2">Link<Input className="mt-1" type="url" maxLength={400} placeholder="https://" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
    <label>Credits<Input className="mt-1" inputMode="decimal" value={f.credits} onChange={(e) => setF({ ...f, credits: e.target.value })} /></label>
    <label className="sm:col-span-2">Programme<Select className="mt-1" value={f.programmeId ?? ""} onChange={(e) => setF({ ...f, programmeId: e.target.value ? Number(e.target.value) : null })}>
      <option value="">Every programme</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</Select></label>
    <label>Semester<Input className="mt-1" inputMode="numeric" placeholder="Any" value={f.semesterNo} onChange={(e) => setF({ ...f, semesterNo: e.target.value })} /></label>
  </>;
}
function ProgrammeRule({ p, edit, institution }: { p: OutsideSetup["programmes"][number]; edit: boolean; institution: OutsideRule }) {
  const { msg, pending, run } = useAct();
  const [v, setV] = useState<OutsideRule | "">(p.rule ?? "");
  return (
    <tr className="border-t border-hair">
      <td className={TD}>{p.code} <span className="text-ink-500">{p.name}</span></td>
      <td className={TD}><span className="flex flex-wrap items-center gap-2">
        <Select className="h-8 w-60" aria-label={`Rule for ${p.code}`} disabled={!edit} value={v} onChange={(e) => setV(e.target.value as OutsideRule | "")}>
          <option value="">Same as the institution ({ruleLabel(institution)})</option>{RULES.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}</Select>
        {edit && v !== (p.rule ?? "") && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => saveOutsideRule(v, p.id))}>Save</Button>}
        <Note m={msg} /></span></td>
    </tr>
  );
}
function ListLine({ c, edit, programmes }: { c: OutsideListRow; edit: boolean; programmes: OutsideSetup["programmes"] }) {
  const { msg, pending, run } = useAct();
  const [f, setF] = useState<OutsideCourseInput | null>(null);
  if (f) return (
    <tr className="border-t border-hair"><td colSpan={7} className={TD}>
      <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); run(() => saveOutsideCourse(c.id, f), () => setF(null)); }}>
        <CourseFields f={f} setF={setF} programmes={programmes} />
        <div className="flex items-end gap-2 sm:col-span-4"><Button size="sm" type="submit" disabled={pending}>Save</Button><Button size="sm" type="button" variant="ghost" onClick={() => setF(null)}>Cancel</Button><Note m={msg} /></div>
      </form></td></tr>);
  return (
    <tr className="border-t border-hair">
      <td className={TD}>{c.link ? <a href={c.link} target="_blank" rel="noopener noreferrer" className="text-[#2a5ee0] hover:underline">{c.course_name}</a> : c.course_name}
        <span className="text-ink-500">{c.course_code ? ` ${c.course_code}` : ""}{c.provider ? `, ${c.provider}` : ""}</span></td>
      <td className={TD}>{c.platform}</td><td className={TD}>{c.programme ?? "Every"}</td><td className={TD}>{c.semester_no ?? "Any"}</td>
      <td className={`${TD} text-right tabular`}>{num(c.credits)}</td><td className={`${TD} text-right tabular`}>{c.registered || ""}</td>
      <td className={`${TD} text-right`}><span className="inline-flex items-center gap-1"><Note m={msg} />
        {edit && <><Button size="sm" variant="ghost" onClick={() => setF({ programmeId: c.programme_id, semesterNo: c.semester_no == null ? "" : String(c.semester_no), platform: c.platform, courseName: c.course_name,
          provider: c.provider ?? "", courseCode: c.course_code ?? "", link: c.link ?? "", credits: num(c.credits) })}>Edit</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => removeOutsideCourse(c.id))}>Remove</Button></>}</span></td>
    </tr>
  );
}

// ---------- desk: registered this semester ----------
export type OutsideBoardRow = { id: number; student_id: number; student_name: string; admission_no: string; platform: string; course_name: string; course_code: string | null;
  credits: number | null; required: boolean; report: string | null; created_at: string };
const REPORT: Record<string, string> = { pending: "Reported, waiting", approved: "Done", rejected: "Not approved" };

export function OutsideRegistrationBoard({ rows }: { rows: OutsideBoardRow[] }) {
  if (!rows.length) return null;
  const done = rows.filter((r) => r.report === "approved").length;
  return (
    <Card>
      <CardHeader title={`Outside courses registered this semester (${rows.length})`} action={<span className="text-[13px] text-ink-500"><span className="tabular">{done}</span> done</span>} />
      <div className="overflow-x-auto"><table className="w-full min-w-[40rem] text-[13px]"><thead className="text-left text-ink-500"><tr>
        <th className={TH}>Student</th><th className={TH}>Course</th><th className={TH}>Platform</th><th className={`${TH} text-right`}>Credits</th><th className={TH}>Report</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className="border-t border-hair"><td className={TD}>{r.student_name} <span className="text-ink-500">{r.admission_no}</span></td>
            <td className={TD}>{r.course_name}{r.course_code ? <span className="text-ink-500"> {r.course_code}</span> : null}{r.required ? <span className="text-ink-500"> (compulsory)</span> : null}</td>
            <td className={TD}>{r.platform}</td><td className={`${TD} text-right tabular`}>{num(r.credits)}</td>
            <td className={`${TD} ${r.report === "approved" ? "text-up" : r.report === "rejected" ? "text-down" : ""}`}>{r.report ? REPORT[r.report] ?? r.report : "Not reported"}</td></tr>))}</tbody></table></div>
    </Card>
  );
}

// ---------- student ----------
export type MyOutsideRow = { id: number; outside_course_id: number | null; semester_id: number; platform: string; course_name: string; provider: string | null; course_code: string | null;
  link: string | null; credits: number | null; required: boolean; report: string | null };
export type MyOutside = { rule: OutsideRule; open: boolean;
  list: { id: number; platform: string; course_name: string; provider: string | null; course_code: string | null; link: string | null; credits: number | null }[]; mine: MyOutsideRow[] };

export function MyOutsideCourses({ semesterId, studentId, data }: { semesterId: number; studentId: number; data: MyOutside }) {
  const { msg, pending, run } = useAct();
  const taken = new Set(data.mine.map((m) => m.outside_course_id).filter((x): x is number => x != null));
  const choices = data.list.filter((c) => !taken.has(c.id));
  const [pick, setPick] = useState<number>(0);
  const blank = { platform: "SWAYAM", courseName: "", provider: "", courseCode: "", link: "", credits: "" };
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState(false);
  if (data.rule === "report" && !data.mine.length) return null;
  const canAdd = data.open && (data.rule === "list" ? choices.length > 0 : data.rule === "free");
  const intro = data.rule === "list" ? "Choose outside courses from your institution's list." : data.rule === "all" ? "These outside courses are compulsory for your programme."
    : data.rule === "free" ? "Register any SWAYAM, NPTEL or other online course you take this semester." : "";
  return (
    <Card>
      <CardHeader title="Outside courses" action={<span className="flex items-center gap-3"><Note m={msg} />{canAdd && !open && <Button size="sm" variant="subtle" onClick={() => setOpen(true)}>Register a course</Button>}</span>} />
      <CardBody className="space-y-3 text-[13px]">
        {intro && <p className="text-ink-700">{intro} When you finish, report it under Outside credits with the certificate.</p>}
        {data.mine.length > 0 ? <div className="overflow-x-auto"><table className="w-full min-w-[32rem]"><thead className="text-left text-ink-500"><tr>
          <th className={TH}>Course</th><th className={TH}>Platform</th><th className={`${TH} text-right`}>Credits</th><th className={TH}>Report</th><th /></tr></thead>
          <tbody>{data.mine.map((m) => (
            <tr key={m.id} className="border-t border-hair">
              <td className={TD}>{m.link ? <a href={m.link} target="_blank" rel="noopener noreferrer" className="text-[#2a5ee0] hover:underline">{m.course_name}</a> : m.course_name}
                <span className="text-ink-500">{m.course_code ? ` ${m.course_code}` : ""}{m.required ? " (compulsory)" : ""}</span></td>
              <td className={TD}>{m.platform}</td><td className={`${TD} text-right tabular`}>{num(m.credits)}</td>
              <td className={`${TD} ${m.report === "approved" ? "text-up" : m.report === "rejected" ? "text-down" : ""}`}>
                {m.report === "approved" ? "Done" : m.report === "pending" ? "Reported, with the office" : m.report === "rejected" ? "Not approved: report again" : "Report when finished"}</td>
              <td className={`${TD} text-right`}>{!m.required && !m.report && data.open && m.semester_id === semesterId &&
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => dropOutsideCourse(m.id))}>Drop</Button>}</td>
            </tr>))}</tbody></table></div>
          : <p className="text-ink-500">{data.rule === "all" ? "Your institution has not listed any compulsory outside courses yet." : "None registered."}</p>}
        {open && data.rule === "list" && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (pick) run(() => registerOutsideCourse(semesterId, studentId, pick, null), () => { setPick(0); setOpen(false); }); }}>
            <label className="min-w-64 flex-1">Course<Select className="mt-1" required value={pick || ""} onChange={(e) => setPick(Number(e.target.value))}>
              <option value="">Choose</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.course_name} ({c.platform}{c.course_code ? `, ${c.course_code}` : ""}{c.credits != null ? `, ${Number(c.credits)} cr` : ""})</option>)}</Select></label>
            <Button size="sm" type="submit" disabled={pending || !pick}>Register</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </form>)}
        {open && data.rule === "free" && (
          <form className="grid gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); run(() => registerOutsideCourse(semesterId, studentId, null, f), () => { setF(blank); setOpen(false); }); }}>
            <label>Platform<Select className="mt-1" required value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</Select></label>
            <label className="sm:col-span-2">Course name<Input className="mt-1" required minLength={2} maxLength={200} value={f.courseName} onChange={(e) => setF({ ...f, courseName: e.target.value })} /></label>
            <label>Offered by<Input className="mt-1" maxLength={120} placeholder="For example IIT Madras" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></label>
            <label>Course code<Input className="mt-1" maxLength={40} value={f.courseCode} onChange={(e) => setF({ ...f, courseCode: e.target.value })} /></label>
            <label>Credits<Input className="mt-1" inputMode="decimal" value={f.credits} onChange={(e) => setF({ ...f, credits: e.target.value })} /></label>
            <label className="sm:col-span-3">Link<Input className="mt-1" type="url" maxLength={400} placeholder="https://" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
            <div className="flex items-end gap-2 sm:col-span-3">
              <Button size="sm" type="submit" disabled={pending}>Register</Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </form>)}
      </CardBody>
    </Card>
  );
}
