"use client";
import { useEffect, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Note, num } from "@/components/graduation/bits";
import type { Opt } from "@/components/graduation/staff-graduation";
import {
  loadEntries, saveEntries, saveLateralRule, removeLateralRule, setBridgeCourse, saveBridgeSetting, addTransfer, removeTransfer, type EntrySet,
} from "@/app/dashboard/graduation/actions";

type Res = { ok: true; message?: string } | { ok: false; error: string };
const Req = () => <span data-req className="text-down" aria-hidden> *</span>;

// Late joiners (0940): lateral entrants (diploma holders who join in semester 3) and transfer students.
// Their earlier semesters count in the degree audit and in promotion; bridge courses must be passed.
export function EntryPanel({ programmes, courses }: { programmes: Opt[]; courses: Opt[] }) {
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const [data, setData] = useState<EntrySet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const reload = (p = prog) => start(async () => { const r = await loadEntries(p); if (r.ok) { setData(r); setError(null); } else setError(r.error); });
  useEffect(() => { if (prog) reload(prog); }, [prog]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (f: () => Promise<Res>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); const x = await loadEntries(prog); if (x.ok) setData(x); });

  if (!programmes.length) return <Note>Add programmes first (Settings, Programmes and courses).</Note>;
  return (
    <div className="space-y-4">
      <Note>Students who join in a later semester (lateral entry from a diploma, or a transfer) don&apos;t sit the earlier semesters here. Mark them below:
        the degree audit and promotion then count their earlier credits, and lateral entrants must pass the bridge courses.</Note>
      <label className="block max-w-md"><span className="t-label mb-1.5 block">Programme<Req /></span>
        <Select required value={prog} onChange={(e) => setProg(Number(e.target.value))}>{programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></label>
      {error && <Note tone="bad">{error}</Note>}
      {data && (
        <>
          <Card><CardHeader title="Credits counted for lateral entry" /><CardBody className="space-y-3 text-[13.5px]">
            <p className="text-ink-500">Automatic: every course of the semesters before they joined (each elective group once). Joining in semester 3: {num(data.auto[3] ?? 0)} credits.
              Give a number instead if your university fixes it.</p>
            {data.rules.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2">
                <span>Joining in semester {r.entry_semester}: {r.exempt_credits == null ? `automatic (${num(data.auto[r.entry_semester] ?? 0)} credits)` : `${num(r.exempt_credits)} credits`}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removeLateralRule(r.id))}>Remove</Button>
              </div>
            ))}
            <RuleAdd pending={pending} onAdd={(sem, credits) => act(() => saveLateralRule(prog, sem, credits))} />
          </CardBody></Card>

          <Card><CardHeader title="Bridge courses" /><CardBody className="space-y-3 text-[13.5px]">
            <p className="text-ink-500">Lateral entrants must pass these. Choose whether they count, as your university&apos;s rules say.</p>
            <div className="flex flex-wrap gap-4">
              {([["in_credits", "Bridge courses count towards degree credits"], ["in_cgpa", "Bridge courses count in CGPA"], ["in_sgpa", "Include bridge courses in semester SGPA"]] as const).map(([k, label]) => (
                <label key={k} className="block w-64"><span className="t-label mb-1.5 block">{label}</span>
                  <Select value={data.bridgeSetting[k] ? "yes" : "no"} disabled={pending}
                    onChange={(e) => act(() => saveBridgeSetting(prog, { ...data.bridgeSetting, [k]: e.target.value === "yes" }))}>
                    <option value="no">No</option><option value="yes">Yes</option></Select></label>
              ))}
              <label className="block w-64"><span className="t-label mb-1.5 block">Bridge courses fill a course category</span>
                <Select value={data.bridgeSetting.fill_category_id ?? 0} disabled={pending}
                  onChange={(e) => act(() => saveBridgeSetting(prog, { ...data.bridgeSetting, fill_category_id: Number(e.target.value) || null }))}>
                  <option value={0}>None</option>
                  {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></label>
            </div>
            {!data.categories.length && <p className="text-[12px] text-ink-500">To fill a category, add course-type or open elective categories under Rules first.</p>}
            {data.bridges.map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-2 border-b border-hair pb-2"><span>{b.code} {b.name}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => setBridgeCourse(prog, b.course_id, false))}>Remove</Button></div>
            ))}
            {!data.bridges.length && <p className="text-ink-500">No bridge courses.</p>}
            <CourseAdd courses={courses} pending={pending} label="Add bridge course" onAdd={(id) => act(() => setBridgeCourse(prog, id, true))} />
          </CardBody></Card>

          <Card><CardHeader title={`Students who joined late (${data.entries.length})`} /><CardBody className="space-y-3 text-[13.5px]">
            <EntryPaste pending={pending} onSave={(t) => act(() => saveEntries(t))} />
            {data.entries.length > 0 && (
              <table className="w-full text-[13px]">
                <thead className="text-left text-ink-500"><tr><th className="py-1 font-medium">Student</th><th className="py-1 font-medium">Joined</th><th className="py-1 font-medium">From</th><th /></tr></thead>
                <tbody>{data.entries.map((e) => (
                  <tr key={e.student_id} className="border-t border-hair">
                    <td className="py-1.5">{e.student?.full_name ?? "Student"} <span className="text-ink-500">{e.student?.admission_no}</span></td>
                    <td className="py-1.5">{e.kind === "lateral" ? "Lateral entry" : "Transfer"}, semester {e.entry_semester}</td>
                    <td className="py-1.5 text-ink-700">{e.came_from ?? ""}</td>
                    <td className="py-1.5 text-right"><Button size="sm" variant="ghost" disabled={pending || !e.student}
                      onClick={() => act(() => saveEntries(`${e.student?.admission_no}, regular`))}>Make regular</Button></td>
                  </tr>))}</tbody>
              </table>
            )}
          </CardBody></Card>

          <Card><CardHeader title="Credits brought by transfer students" /><CardBody className="space-y-3 text-[13.5px]">
            <p className="text-ink-500">Pick the matching course here when there is one: it then counts as passed. Credits without a match add to the total only.</p>
            {data.transfers.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2">
                <span>{t.student?.full_name ?? "Student"} <span className="text-ink-500">{t.student?.admission_no}</span>: {t.title}, {num(t.credits)} credits{t.grade ? `, grade ${t.grade}` : ""}
                  {t.course ? ` (counts as ${t.course.code})` : ""}{t.from_institution ? `, ${t.from_institution}` : ""}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removeTransfer(t.id))}>Remove</Button>
              </div>
            ))}
            <TransferAdd courses={courses} pending={pending} onAdd={(x) => act(() => addTransfer(x))} />
          </CardBody></Card>
        </>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
    </div>
  );
}

function RuleAdd({ pending, onAdd }: { pending: boolean; onAdd: (sem: number, credits: string) => void }) {
  const [sem, setSem] = useState("3");
  const [credits, setCredits] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-hair pt-3">
      <label className="block w-36"><span className="t-label mb-1.5 block">Joins in semester<Req /></span><Input required inputMode="numeric" value={sem} onChange={(e) => setSem(e.target.value)} /></label>
      <label className="block w-36"><span className="t-label mb-1.5 block">Credits counted</span><Input inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="Automatic" /></label>
      <Button size="sm" variant="subtle" disabled={pending || !(Number(sem) >= 2)} onClick={() => onAdd(Number(sem), credits)}>Save</Button>
    </div>
  );
}

function CourseAdd({ courses, pending, label, onAdd }: { courses: Opt[]; pending: boolean; label: string; onAdd: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [id, setId] = useState<number>(0);
  const list = courses.filter((c) => !q.trim() || c.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200);
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
      <label className="block"><span className="t-label mb-1.5 block">Find a course</span><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
      <Select required aria-label="Course" className="w-72" value={id} onChange={(e) => setId(Number(e.target.value))}><option value={0}>Choose</option>{list.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
      <Button size="sm" variant="subtle" disabled={pending || !id} onClick={() => onAdd(id)}>{label}</Button>
    </div>
  );
}

function EntryPaste({ pending, onSave }: { pending: boolean; onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="space-y-2">
      <label className="block"><span className="t-label mb-1.5 block">One student per line: admission no, lateral or transfer, semester they joined, where from<Req /></span>
        <textarea required rows={4} className="w-full rounded-sm border border-hair bg-surface px-3 py-2 font-mono text-[13px]" value={text} onChange={(e) => setText(e.target.value)}
          placeholder={"BT24L001, lateral, 3, Diploma in CSE, Govt Polytechnic\nBT24T002, transfer, 3, ABC Engineering College"} /></label>
      <p className="text-[12px] text-ink-500">Write regular to undo. You can paste straight from a spreadsheet.</p>
      <Button size="sm" disabled={pending || !text.trim()} onClick={() => { onSave(text); setText(""); }}>Save list</Button>
    </div>
  );
}

function TransferAdd({ courses, pending, onAdd }: { courses: Opt[]; pending: boolean; onAdd: (x: { admissionNo: string; title: string; credits: string; courseId: number | null; grade: string; from: string }) => void }) {
  const [adm, setAdm] = useState("");
  const [title, setTitle] = useState("");
  const [credits, setCredits] = useState("");
  const [course, setCourse] = useState(0);
  const [grade, setGrade] = useState("");
  const [from, setFrom] = useState("");
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="t-label mb-1.5 block">Admission no<Req /></span><Input required value={adm} onChange={(e) => setAdm(e.target.value)} /></label>
        <label className="block"><span className="t-label mb-1.5 block">Course passed elsewhere<Req /></span><Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Engineering Mathematics I" /></label>
        <label className="block"><span className="t-label mb-1.5 block">Credits<Req /></span><Input required inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} /></label>
        <label className="block"><span className="t-label mb-1.5 block">Counts as (our course)</span>
          <Select value={course} onChange={(e) => setCourse(Number(e.target.value))}><option value={0}>No match</option>{courses.slice(0, 2000).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></label>
        <label className="block"><span className="t-label mb-1.5 block">Grade</span><Input value={grade} onChange={(e) => setGrade(e.target.value)} /></label>
        <label className="block"><span className="t-label mb-1.5 block">From</span><Input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="College or university" /></label>
      </div>
      <Button size="sm" variant="subtle" disabled={pending || !adm.trim() || !title.trim() || !credits.trim()}
        onClick={() => { onAdd({ admissionNo: adm, title, credits, courseId: course || null, grade, from }); setTitle(""); setCredits(""); setCourse(0); setGrade(""); }}>Add credits</Button>
    </div>
  );
}
