"use client";
import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { downloadPdf, downloadPdfBook } from "@/lib/pdf";
import { admitCardPdf } from "@/components/exams/admit-pdf";
import { useInst } from "@/i18n/provider";
import { saveSession, publishSession, deleteSession, savePaper, deletePaper, admitCards, suppAdmitCards } from "@/app/dashboard/exam-timetable/actions";
import { sessionSeats } from "@/app/dashboard/exam-cell/actions";
import { studentPhotos } from "@/app/dashboard/photos-action";

export type SessionView = { id: number; name: string; term: number; assessment_type_id: number; instructions: string | null; withhold_fee_dues: boolean; published_at: string | null; kind?: string };
export type PaperView = { id: number; session_id: number; class_id: number | null; subject_id: number; exam_date: string; starts_at: string; ends_at: string; max_marks: number; note: string | null; component?: string; optional_group?: string | null; subject: { name: string } | null; for_student?: number };
type Opt = { id: number; name: string };

function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p>;
}
const dmy = (iso: string) => iso.split("-").reverse().join("/");
// the next working day after a date (Sunday skipped): date sheets usually have one paper a day
const nextDay = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const hm = (t: string) => t.slice(0, 5);

function SessionForm({ s, types, onSaved }: { s: SessionView | null; types: Opt[]; onSaved: (id?: number) => void }) {
  const uid = useId();
  const [name, setName] = useState(s?.name ?? "");
  const [term, setTerm] = useState(s?.term ?? 1);
  const [typeId, setTypeId] = useState(s?.assessment_type_id ?? types[0]?.id ?? 0);
  const [instructions, setInstructions] = useState(s?.instructions ?? "");
  const [withhold, setWithhold] = useState(s?.withhold_fee_dues ?? false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Exam name" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} required value={name} placeholder="Half-Yearly Examination" onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Term" htmlFor={`${uid}-t`}><Select id={`${uid}-t`} required value={term} onChange={(e) => setTerm(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>Term {n}</option>)}</Select></Field>
        <Field label="Exam type" htmlFor={`${uid}-y`}><Select id={`${uid}-y`} required value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      </div>
      <Field label="Instructions on the admit card (optional)" htmlFor={`${uid}-i`}><Textarea id={`${uid}-i`} rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={withhold} onChange={(e) => setWithhold(e.target.checked)} className="h-4 w-4 accent-[#2a5ee0]" />
        Hold back admit cards of students with overdue fees before the first paper</label>
      <div className="flex items-center gap-3">
        <Button disabled={pending} onClick={() => start(async () => { const r = await saveSession({ id: s?.id, name, term, typeId, instructions, withhold }); setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error }); if (r.ok) onSaved(r.id); })}>{s ? "Save exam" : "Create exam"}</Button>
        <Msg m={msg} />
      </div>
    </div>
  );
}

export function ExamsDesk({ canEdit, sessions, sessionId, papers, types, classes, subjects, sections, school, verifyBase }: {
  canEdit: boolean; sessions: SessionView[]; sessionId: number | null; papers: PaperView[]; types: Opt[];
  classes: { id: number; name: string; subjects: number[] }[]; subjects: Opt[]; sections: { id: number; label: string; classId: number }[]; school: string; verifyBase: string;
}) {
  const uid = useId();
  const router = useRouter();
  const s = sessions.find((x) => x.id === sessionId) ?? null;
  const [creating, setCreating] = useState(sessions.length === 0);
  const [editing, setEditing] = useState(false);
  const [classId, setClassId] = useState(classes[0]?.id ?? 0);
  const blankPaper = { id: null as number | null, subjectId: 0, date: "", start: "09:00", end: "12:00", max: "80", note: "", component: "Theory", group: "" };
  const [paper, setPaper] = useState(blankPaper);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? 0);
  const [withheld, setWithheld] = useState<{ name: string; reason: string }[]>([]);
  const [debarred, setDebarred] = useState<{ name: string; reason: string }[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const HE = useInst() !== "school";
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); router.refresh(); });
  // supplementary and improvement exams: papers are set per course ("By course", class 0)
  const byCourse = !!s && s.kind !== undefined && s.kind !== "regular";
  const classPapers = papers.filter((p) => (classId === 0 ? p.class_id == null : p.class_id === classId));
  const subjOpts = classId === 0 ? subjects : subjects.filter((x) => (classes.find((c) => c.id === classId)?.subjects ?? []).includes(x.id));

  // one section's cards as one PDF; returns what happened so "Every section" can add it up
  const admitFor = async (sec: { id: number; label: string; classId: number }): Promise<{ ok: boolean; text: string; count: number; withheld: { name: string; reason: string }[]; debarred: { name: string; reason: string }[]; noPic: number }> => {
    const none = { count: 0, withheld: [], debarred: [], noPic: 0 };
    if (!s) return { ok: false, text: "", ...none };
    const r = await admitCards(s.id, sec.id);
    if (!r.ok) return { ok: false, text: r.error, ...none };
    const classPapers = papers.filter((p) => p.class_id === sec.classId || p.class_id == null);
    if (!classPapers.length) return { ok: false, text: `No papers are set for ${sec.label} in this exam.`, ...none };
    // colleges: a hall ticket lists only the student's registered courses
    const seats = await sessionSeats(s.id, undefined, sec.id);
    const seatOf = (sid: number, d: string, t: string) => { const x = seats.find((y) => y.student_id === sid && y.exam_date === d && y.starts_at.slice(0, 5) === t.slice(0, 5)); return x ? `${x.room}, seat ${x.seat_label || x.seat_no}` : null; };
    // a barred paper is marked only "Debarred" on the card; the reason is not printed
    const papersFor = (ids: number[] | null, sid?: number, barred?: number[]) => classPapers.filter((p) => !ids || ids.includes(p.subject_id))
      .map((p) => ({ date: p.exam_date, start: p.starts_at, end: p.ends_at, subject: p.subject?.name ?? "", note: barred?.includes(p.subject_id) ? "Debarred" : [p.note, sid ? seatOf(sid, p.exam_date, p.starts_at) : null].filter(Boolean).join(" ") || null }));
    const ok = r.rows.filter((x) => !x.withheld);
    const withheld = r.rows.filter((x) => x.withheld).map((x) => ({ name: `${x.student_name} (${sec.label})`, reason: x.reason ?? "" }));
    const debarred = ok.filter((x) => x.barred?.length).map((x) => ({ name: `${x.student_name} (${sec.label})`, reason: x.barred!.map((b) => b.reason).join("; ") }));
    if (!ok.length) return { ok: false, text: `Every ${HE ? "hall ticket" : "admit card"} in ${sec.label} is held back.`, count: 0, withheld, debarred, noPic: 0 };
    const pics = await studentPhotos(ok.map((x) => x.student_id));
    const noPic = ok.filter((x) => !pics[x.student_id]).length;
    await downloadPdfBook(ok.map((x) => admitCardPdf({ exam: s.name, school, student: x.student_name, admissionNo: x.admission_no, roll: x.roll_no, classLabel: x.class_label, instructions: s.instructions, papers: papersFor(x.subject_ids, x.student_id, x.barred?.map((b) => b.subject_id)), higherEd: HE, verifyUrl: verifyBase + x.verify_token, photo: pics[x.student_id] ?? null })), `${HE ? "Hall tickets" : "Admit cards"} ${sec.label} ${s.name}`);
    return { ok: true, text: "", count: ok.length, withheld, debarred, noPic };
  };
  const cardWord = (n: number) => `${n} ${HE ? "hall ticket" : "admit card"}${n === 1 ? "" : "s"}`;
  const photoNote = (n: number) => n ? ` ${cardWord(n)} printed without a photo. Add photos in Students, Manage records, Student photos.` : "";
  const printAdmit = () => start(async () => {
    const sec = sections.find((x) => x.id === sectionId);
    if (!sec) return;
    setMsg(null);
    const r = await admitFor(sec);
    setWithheld(r.withheld); setDebarred(r.debarred);
    setMsg(r.ok ? { ok: !r.noPic, text: `${cardWord(r.count)} downloaded.${photoNote(r.noPic)}` } : { ok: false, text: r.text });
  });
  // every section, one PDF each, one after another (a single file for a whole college would be too big for the browser)
  const withPapers = sections.filter((x) => papers.some((p) => p.class_id === x.classId || p.class_id == null));
  const printEvery = () => start(async () => {
    setMsg(null);
    let count = 0, noPic = 0, files = 0;
    const wh: { name: string; reason: string }[] = [], db: { name: string; reason: string }[] = [], skipped: string[] = [];
    for (const [i, sec] of withPapers.entries()) {
      setMsg({ ok: true, text: `Preparing ${sec.label} (${i + 1} of ${withPapers.length})…` });
      const r = await admitFor(sec);
      wh.push(...r.withheld); db.push(...r.debarred);
      if (r.ok) { count += r.count; noPic += r.noPic; files++; } else skipped.push(r.text);
    }
    setWithheld(wh); setDebarred(db);
    setMsg({ ok: !noPic && !skipped.length, text: `${cardWord(count)} downloaded in ${files} file${files === 1 ? "" : "s"}, one per section.${photoNote(noPic)}${skipped.length ? ` Skipped: ${skipped.slice(0, 3).join(" ")}${skipped.length > 3 ? ` and ${skipped.length - 3} more` : ""}` : ""}` });
  });

  const printAll = () => start(async () => {
    if (!s) return;
    const r = await suppAdmitCards(s.id);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    const course = papers.filter((p) => p.class_id == null && p.session_id === s.id);
    if (!course.length) { setMsg({ ok: false, text: "Set the papers (By course) first." }); return; }
    const ok = r.rows.filter((x) => !x.withheld);
    setWithheld(r.rows.filter((x) => x.withheld).map((x) => ({ name: x.student_name, reason: x.reason ?? "" })));
    if (!ok.length) { setMsg({ ok: false, text: "Every hall ticket is held back." }); return; }
    const pics = await studentPhotos(ok.map((x) => x.student_id));
    const seatsAll = await sessionSeats(s.id);
    await downloadPdfBook(ok.map((x) => admitCardPdf({ exam: s.name, school, student: x.student_name, admissionNo: x.admission_no, roll: x.roll_no, classLabel: x.class_label, instructions: s.instructions,
      papers: course.filter((p) => (x.subject_ids ?? []).includes(p.subject_id)).map((p) => { const st = seatsAll.find((y) => y.student_id === x.student_id && y.exam_date === p.exam_date && y.starts_at.slice(0, 5) === p.starts_at.slice(0, 5));
        return { date: p.exam_date, start: p.starts_at, end: p.ends_at, subject: p.subject?.name ?? "", note: [p.note, st ? `${st.room}, seat ${st.seat_label || st.seat_no}` : null].filter(Boolean).join(" ") || null }; }),
      photo: pics[x.student_id] ?? null, higherEd: HE, verifyUrl: verifyBase + x.verify_token })), `Hall tickets ${s.name}`);
    setMsg({ ok: true, text: `${ok.length} hall tickets downloaded.` });
  });

  return (
    <div className="space-y-4">
      {canEdit && (creating || editing || !s) && (
        <Card>
          <CardHeader title={editing && s ? `Edit ${s.name}` : "New exam"} action={s && <Button size="sm" variant="ghost" onClick={() => { setCreating(false); setEditing(false); }}>Close</Button>} />
          <CardBody><SessionForm s={editing ? s : null} types={types} onSaved={(id) => { setCreating(false); setEditing(false); router.push(`/dashboard/exam-timetable?exam=${id}`); router.refresh(); }} /></CardBody>
        </Card>
      )}
      {s && (
        <Card>
          <CardHeader title={s.name} action={
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[12px] ${s.published_at ? "text-up" : "text-ink-500"}`}>{s.published_at ? "Published" : "Draft: families cannot see it"}</span>
              {canEdit && <>
                <Button size="sm" variant={s.published_at ? "ghost" : "primary"} disabled={pending} onClick={() => run(() => publishSession(s.id, !s.published_at))}>{s.published_at ? "Hide" : "Publish"}</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>New exam</Button>
                {confirm === `s${s.id}`
                  ? <Button size="sm" variant="danger" disabled={pending} onClick={() => { setConfirm(null); run(() => deleteSession(s.id)); }}>Remove this exam and its papers</Button>
                  : <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm(`s${s.id}`)}>Remove</Button>}
              </>}
            </div>} />
          <CardBody className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Class">
              {byCourse && (
                <button role="tab" aria-selected={classId === 0} onClick={() => { setClassId(0); setPaper(blankPaper); }}
                  className={`rounded-sm border px-2.5 py-1 text-[13px] ${classId === 0 ? "border-[#2a5ee0] bg-[#f4f5f5] text-[#2a5ee0]" : "border-hair bg-white text-ink-700"}`}>
                  By course<span className="ml-1 text-[11px] text-ink-500">{papers.filter((p) => p.class_id == null).length || ""}</span></button>
              )}
              {classes.map((c) => (
                <button key={c.id} role="tab" aria-selected={c.id === classId} onClick={() => { setClassId(c.id); setPaper(blankPaper); }}
                  className={`rounded-sm border px-2.5 py-1 text-[13px] ${c.id === classId ? "border-[#2a5ee0] bg-[#f4f5f5] text-[#2a5ee0]" : "border-hair bg-white text-ink-700"}`}>
                  {c.name}<span className="ml-1 text-[11px] text-ink-500">{papers.filter((p) => p.class_id === c.id).length || ""}</span></button>
              ))}
            </div>
            <table className="w-full text-[13px]">
              <thead className="bg-[#fafafa] text-left text-ink-500"><tr><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Time</th><th className="px-3 py-2 font-medium">Subject</th><th className="px-3 py-2 font-medium">Paper</th><th className="px-3 py-2 text-right font-medium">Max</th><th className="px-3 py-2 font-medium">Note</th>{canEdit && <th />}</tr></thead>
              <tbody>
                {classPapers.length === 0 && <tr><td colSpan={7} className="px-3 py-3 text-ink-500">No papers for this class yet.</td></tr>}
                {classPapers.map((p) => (
                  <tr key={p.id} className="border-t border-hair">
                    <td className="px-3 py-2 tabular">{dmy(p.exam_date)}</td><td className="px-3 py-2 tabular">{hm(p.starts_at)} to {hm(p.ends_at)}</td>
                    <td className="px-3 py-2">{p.subject?.name}</td><td className="px-3 py-2">{p.component ?? "Theory"}{p.optional_group ? <span className="ml-1 text-[11px] text-ink-500">(option: {p.optional_group})</span> : null}</td>
                    <td className="px-3 py-2 text-right tabular">{Number(p.max_marks)}</td><td className="px-3 py-2">{p.note}</td>
                    {canEdit && <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" onClick={() => setPaper({ id: p.id, subjectId: p.subject_id, date: p.exam_date, start: hm(p.starts_at), end: hm(p.ends_at), max: String(Number(p.max_marks)), note: p.note ?? "", component: p.component ?? "Theory", group: p.optional_group ?? "" })}>Edit</Button>
                      {confirm === `p${p.id}`
                        ? <Button size="sm" variant="danger" disabled={pending} onClick={() => { setConfirm(null); run(() => deletePaper(p.id)); }}>Remove</Button>
                        : <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm(`p${p.id}`)}>Remove</Button>}
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {canEdit && (
              <div className="grid items-end gap-2 border-t border-hair pt-3 sm:grid-cols-4 xl:grid-cols-9">
                <Field label="Subject" htmlFor={`${uid}-s`}><Select id={`${uid}-s`} required value={paper.subjectId || ""} disabled={!!paper.id} onChange={(e) => setPaper({ ...paper, subjectId: Number(e.target.value) })}>
                  <option value="">Choose</option>{subjOpts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
                <Field label="Date" htmlFor={`${uid}-d`}><Input id={`${uid}-d`} required type="date" value={paper.date} onChange={(e) => setPaper({ ...paper, date: e.target.value })} /></Field>
                <Field label="Starts" htmlFor={`${uid}-a`}><Input id={`${uid}-a`} required type="time" value={paper.start} onChange={(e) => setPaper({ ...paper, start: e.target.value })} /></Field>
                <Field label="Ends" htmlFor={`${uid}-b`}><Input id={`${uid}-b`} required type="time" value={paper.end} onChange={(e) => setPaper({ ...paper, end: e.target.value })} /></Field>
                <Field label="Max marks" htmlFor={`${uid}-m`}><Input id={`${uid}-m`} required inputMode="decimal" value={paper.max} onChange={(e) => setPaper({ ...paper, max: e.target.value })} /></Field>
                <Field label="Paper" htmlFor={`${uid}-c`}><Select id={`${uid}-c`} value={paper.component} onChange={(e) => setPaper({ ...paper, component: e.target.value })}>
                  {["Theory", "Practical", "Oral", "Project"].map((x) => <option key={x}>{x}</option>)}</Select></Field>
                <Field label="Optional group" htmlFor={`${uid}-g`}><Input id={`${uid}-g`} value={paper.group} placeholder="e.g. Language" onChange={(e) => setPaper({ ...paper, group: e.target.value })} /></Field>
                <Field label="Note (optional)" htmlFor={`${uid}-o`}><Input id={`${uid}-o`} value={paper.note} onChange={(e) => setPaper({ ...paper, note: e.target.value })} /></Field>
                <Button disabled={pending || !paper.subjectId} onClick={() => run(async () => {
                  const r = await savePaper({ id: paper.id, sessionId: s.id, classId: classId || null, subjectId: paper.subjectId, date: paper.date, start: paper.start, end: paper.end, max: paper.max, note: paper.note, component: paper.component, group: paper.group });
                  if (r.ok && paper.id) setPaper({ ...blankPaper, date: paper.date, start: paper.start, end: paper.end, max: paper.max });
                  else if (r.ok) {
                    const nextSubject = subjOpts.find((x) => x.id !== paper.subjectId && !classPapers.some((p) => p.subject_id === x.id))?.id ?? 0;
                    setPaper({ ...blankPaper, subjectId: nextSubject, date: nextDay(paper.date), start: paper.start, end: paper.end, max: paper.max });
                  }
                  return r;
                })}>{paper.id ? "Save paper" : "Add paper"}</Button>
              </div>
            )}
            {canEdit && !byCourse && classPapers.length > 0 && classes.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-hair pt-3 text-[13px]">
                <span className="text-ink-700">{HE ? "Same papers for another programme year:" : "Same date sheet for another class:"}</span>
                <Select className="h-8 w-44 text-[13px]" aria-label="Copy these papers to class" value="" disabled={pending} onChange={(e) => {
                  const to = classes.find((c) => c.id === Number(e.target.value));
                  if (!to) return;
                  start(async () => {
                    const have = papers.filter((p) => p.class_id === to.id);
                    const todo = classPapers.filter((p) => to.subjects.includes(p.subject_id) && !have.some((h) => h.subject_id === p.subject_id && (h.component ?? "Theory") === (p.component ?? "Theory")));
                    let done = 0; let fail = "";
                    for (const p of todo) {
                      const r = await savePaper({ id: null, sessionId: s.id, classId: to.id, subjectId: p.subject_id, date: p.exam_date, start: hm(p.starts_at), end: hm(p.ends_at), max: String(Number(p.max_marks)), note: p.note ?? "", component: p.component ?? "Theory", group: p.optional_group ?? "" });
                      if (r.ok) done++; else fail = r.error ?? "";
                    }
                    const skipped = classPapers.length - todo.length;
                    setMsg({ ok: !fail, text: `${done} paper${done === 1 ? "" : "s"} copied to ${to.name}.${skipped ? ` ${skipped} skipped: already set there, or ${to.name} does not have the subject.` : ""}${fail ? ` Not copied: ${fail}` : ""}` });
                    router.refresh();
                  });
                }}>
                  <option value="">Copy these papers to…</option>
                  {classes.filter((c) => c.id !== classId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
            )}
            <Msg m={msg} />
          </CardBody>
        </Card>
      )}
      {s && sections.length > 0 && (
        <Card>
          <CardHeader title={HE ? "Hall tickets" : "Admit cards"} />
          <CardBody className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select className="h-9 w-40 text-[13px]" aria-label={HE ? "Section for hall tickets" : "Section for admit cards"} value={sectionId} onChange={(e) => setSectionId(Number(e.target.value))}>
                {sections.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select>
              <Button size="sm" variant="subtle" disabled={pending} onClick={printAdmit}>{HE ? "Download hall tickets" : "Download admit cards"}</Button>
              {!byCourse && withPapers.length > 1 && <Button size="sm" variant="subtle" disabled={pending} onClick={printEvery}>Every section with papers ({withPapers.length})</Button>}
              {byCourse && <Button size="sm" variant="subtle" disabled={pending} onClick={printAll}>All candidates</Button>}
              {s.withhold_fee_dues && <span className="text-[12px] text-ink-500">Students with overdue fees are held back.</span>}
            </div>
            {withheld.length > 0 && (
              <div className="rounded-sm border border-hair p-2 text-[12px]">
                <p className="font-medium text-down">Held back ({withheld.length})</p>
                <ul>{withheld.map((w) => <li key={w.name}>{w.name}: {w.reason}</li>)}</ul>
              </div>
            )}
            {debarred.length > 0 && (
              <div className="rounded-sm border border-hair p-2 text-[12px]">
                <p className="font-medium text-down">Printed with some papers debarred ({debarred.length})</p>
                <ul>{debarred.map((w) => <li key={w.name}>{w.name}: {w.reason}</li>)}</ul>
              </div>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

type FamilyChild = { id: number; name: string; sectionId: number; classId: number };

// One student's exam: the date sheet, the hall ticket, and (colleges) which papers are barred for shortage and why.
function FamilyCard({ s, k, mine, school, verifyBase, higherEd, setMsg }: {
  s: SessionView; k: FamilyChild; mine: PaperView[]; school: string; verifyBase: string; higherEd: boolean; setMsg: (m: { ok: boolean; text: string } | null) => void;
}) {
  const HE = higherEd;
  const [pending, start] = useTransition();
  const [info, setInfo] = useState<{ held: string | null; barred: { subject_id: number; subject: string; reason: string }[] } | null>(null);
  useEffect(() => {
    if (!higherEd || s.kind !== "regular") return;
    let live = true;
    admitCards(s.id, k.sectionId, k.id).then((r) => {
      if (!live || !r.ok || !r.rows[0]) return;
      const row = r.rows[0];
      setInfo({ held: row.withheld ? row.reason : null, barred: row.barred ?? [] });
    });
    return () => { live = false; };
  }, [higherEd, s.id, s.kind, k.id, k.sectionId]);
  const barredIds = (info?.barred ?? []).map((b) => b.subject_id);
  return (
    <Card>
      <CardHeader title={`${s.name}: ${k.name}`} action={
        <Button size="sm" variant="subtle" disabled={pending} onClick={() => start(async () => {
          setMsg(null);
          const r = await admitCards(s.id, k.sectionId, k.id);
          if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
          const row = r.rows[0];
          if (!row) { setMsg({ ok: false, text: `No ${HE ? "hall ticket" : "admit card"} is available yet.` }); return; }
          if (row.withheld) { setMsg({ ok: false, text: `The ${HE ? "hall ticket" : "admit card"} is held back: ${row.reason}. Please contact the office.` }); return; }
          const pic = (await studentPhotos([k.id]))[k.id] ?? null;
          const bar = (row.barred ?? []).map((b) => b.subject_id);
          await downloadPdf(admitCardPdf({ exam: s.name, school, student: row.student_name, admissionNo: row.admission_no, roll: row.roll_no, classLabel: row.class_label, instructions: s.instructions, photo: pic,
            papers: mine.filter((p) => !row.subject_ids || row.subject_ids.includes(p.subject_id)).map((p) => ({ date: p.exam_date, start: p.starts_at, end: p.ends_at, subject: p.subject?.name ?? "", note: bar.includes(p.subject_id) ? "Debarred" : p.note })), higherEd: HE, verifyUrl: verifyBase + row.verify_token }));
        })}>{HE ? "Download hall ticket" : "Download admit card"}</Button>} />
      <CardBody className="p-0">
        {info?.held && <p role="alert" className="border-b border-hair px-4 py-2 text-[13px] font-medium text-down">Hall ticket held back: {info.held}. Please contact the office.</p>}
        {info && info.barred.length > 0 && (
          <div role="alert" className="border-b border-hair px-4 py-2 text-[13px]">
            <p className="font-medium text-down">Debarred from {info.barred.length === 1 ? "one paper" : `${info.barred.length} papers`}. Your hall ticket shows {info.barred.length === 1 ? "it" : "them"} as Debarred. You may sit the other papers.</p>
            <ul className="mt-0.5 text-ink-900">{info.barred.map((b) => <li key={b.subject_id}>{b.reason}</li>)}</ul>
            <p className="mt-0.5 text-ink-500">Think this is wrong? Ask your department or the exam department.</p>
          </div>
        )}
        <table className="w-full text-[13px]">
          <tbody>{mine.map((p) => (
            <tr key={p.id} className="border-t border-hair first:border-t-0">
              <td className="px-4 py-2 tabular">{dmy(p.exam_date)}</td><td className="px-4 py-2 tabular">{hm(p.starts_at)} to {hm(p.ends_at)}</td>
              <td className="px-4 py-2">{p.subject?.name}{barredIds.includes(p.subject_id) && <span className="ml-2 font-medium text-down">Debarred</span>}</td>
            </tr>))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

export function FamilyExams({ sessions, papers, kids, school, verifyBase, higherEd }: {
  sessions: SessionView[]; papers: PaperView[]; kids: FamilyChild[]; school: string; verifyBase: string; higherEd?: boolean;
}) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-4">
      {kids.map((k) => sessions.map((s) => {
        const mine = papers.filter((p) => p.session_id === s.id && (p.for_student == null ? p.class_id === k.classId || p.class_id == null : p.for_student === k.id));
        if (!mine.length) return null;
        return <FamilyCard key={`${k.id}-${s.id}`} s={s} k={k} mine={mine} school={school} verifyBase={verifyBase} higherEd={!!higherEd} setMsg={setMsg} />;
      }))}
      <Msg m={msg} />
    </div>
  );
}
