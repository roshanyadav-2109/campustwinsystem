"use client";
// The staff's exam timetable: one exam, its papers in one table by date, every form at the side. Hall tickets (admit cards in
// schools) come from one button. Rules as before: the exam department edits, everybody else reads.
import { PhonePapers } from "@/phone/papers";
import { useState, useTransition } from "react";
import { useNavigate } from "@/components/nav-progress";
import { downloadPdfBook } from "@/lib/pdf";
import { admitCardPdf } from "@/components/exams/admit-pdf";
import { useInst } from "@/i18n/provider";
import { saveSession, publishSession, deleteSession, savePaper, deletePaper, admitCards, suppAdmitCards } from "@/app/dashboard/exam-timetable/actions";
import { sessionSeats } from "@/app/dashboard/exam-cell/actions";
import { studentPhotos } from "@/app/dashboard/photos-action";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, PageHead, Select, Tabs, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, FactsRow, FactsTable, OpenButton, SidePanel } from "@/ui/kit";
import { useAct } from "./desk-parts";
import { count, day, hm, num, shortDay, span } from "./fmt";

export type SessionView = { id: number; name: string; term: number; assessment_type_id: number; instructions: string | null; withhold_fee_dues: boolean; published_at: string | null; kind?: string };
export type PaperView = { id: number; session_id: number; class_id: number | null; subject_id: number; exam_date: string; starts_at: string; ends_at: string; max_marks: number; note: string | null; component?: string; optional_group?: string | null; subject: { name: string } | null; for_student?: number };
type Opt = { id: number; name: string };
type ClassOpt = { id: number; name: string; subjects: number[] };
type SectionOpt = { id: number; label: string; classId: number };
type Tab = { href: string; label: string; active: boolean; needs?: number };
type Panel = { kind: "new" | "settings" | "add" | "copy" | "cards" } | { kind: "paper"; id: number } | null;

// the next working day after a date (Sunday skipped): date sheets usually have one paper a day
const nextDay = (iso: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const kindOf = (p: PaperView) => `${p.component ?? "Theory"}${p.optional_group ? ` (option: ${p.optional_group})` : ""}`;

export function ExamsDesk({ canEdit, sessions, sessionId, papers, types, classes, subjects, sections, school, verifyBase, tabs, aside, children }: {
  canEdit: boolean; sessions: SessionView[]; sessionId: number | null; papers: PaperView[]; types: Opt[];
  classes: ClassOpt[]; subjects: Opt[]; sections: SectionOpt[]; school: string; verifyBase: string;
  /** the other sections of the page, for the exam department */ tabs: Tab[];
  /** a side job of the whole page, first in the title row */ aside?: React.ReactNode;
  /** the open section, when it is not the papers */ children?: React.ReactNode;
}) {
  const navigate = useNavigate();
  const HE = useInst() !== "school";
  const s = sessions.find((x) => x.id === sessionId) ?? null;
  const [panel, setPanel] = useState<Panel>(canEdit && !sessions.length ? { kind: "new" } : null);
  const [picked, setPicked] = useState("");
  const { pending, run, note, setMsg } = useAct();
  // supplementary and improvement exams: papers are set per course ("By course", class 0)
  const byCourse = !!s && s.kind !== undefined && s.kind !== "regular";
  const all = papers.filter((p) => (p.class_id == null ? byCourse : classes.some((c) => c.id === p.class_id)));
  const list = all.filter((p) => !picked || String(p.class_id ?? 0) === picked);
  const nameOf = (id: number | null) => (id == null ? "By course" : classes.find((c) => c.id === id)?.name ?? "");
  const paper = panel?.kind === "paper" ? all.find((p) => p.id === panel.id) : undefined;
  const shown = classes.find((c) => String(c.id) === picked);
  const latest = sessions.at(-1)?.id;
  const show = (p: Panel) => { setMsg(null); setPanel(p); };
  const close = () => show(null);
  const first = all[0]?.exam_date, last = all.at(-1)?.exam_date;
  const cards = HE ? "Hall tickets" : "Admit cards";
  const title = !panel ? "" : panel.kind === "paper" ? `${paper?.subject?.name ?? "Paper"}` : { new: "New exam", settings: "Exam settings", add: "Add a paper", copy: "Copy to another class", cards }[panel.kind];

  return (
    <div>
      <PageHead title="Exam timetable">
        {aside}
        {s && sections.length > 0 && <Btn icon="download-simple" aria-expanded={panel?.kind === "cards"} onClick={() => show({ kind: "cards" })}>{cards}</Btn>}
        {canEdit && s && <Btn aria-expanded={panel?.kind === "settings"} onClick={() => show({ kind: "settings" })}>Exam settings</Btn>}
        {canEdit && s && !s.published_at && <Btn disabled={pending} onClick={() => run(() => publishSession(s.id, true))}>Publish</Btn>}
        {canEdit && s && !children && <Btn kind="primary" icon="new" onClick={() => show({ kind: "add" })}>Add a paper</Btn>}
      </PageHead>
      {tabs.length > 1 && <Tabs label="Exam timetable" items={tabs} />}
      {(s || canEdit) && <FilterBar clear={picked ? () => setPicked("") : undefined}
        right={canEdit && <>
          {!children && shown && !byCourse && list.length > 0 && classes.length > 1 && <Btn size={28} onClick={() => show({ kind: "copy" })}>Copy to another class</Btn>}
          <Btn size={28} icon="new" onClick={() => show({ kind: "new" })}>New exam</Btn>
        </>}>
        {s && <Filter label="Exam" value={String(s.id)} changed={s.id !== latest} onChange={(v) => { const q = new URLSearchParams(window.location.search); q.set("exam", v); navigate(`/dashboard/exam-timetable?${q}`); }}
          options={[...sessions].reverse().map((x) => ({ value: String(x.id), label: `${x.name}${x.published_at ? "" : " (draft)"}` }))} />}
        {s && !children && (classes.length > 1 || byCourse) && <Filter label="Class" value={picked} changed={!!picked} onChange={setPicked}
          options={[{ value: "", label: "All" }, ...(byCourse ? [{ value: "0", label: "By course" }] : []), ...classes.map((c) => ({ value: String(c.id), label: c.name }))]} />}
      </FilterBar>}
      {panel === null && note && <div className="mb-4">{note}</div>}
      {children ?? (!s ? <Empty art="no-exams" icon="exams" title="No exams yet" action={canEdit && <Btn onClick={() => show({ kind: "new" })}>New exam</Btn>} /> : <>
        <div className="ph-two"><FactsRow facts={[["Status", s.published_at ? "Published" : "Draft, families can't see it"], ["Dates", first ? first === last ? day(first) : `${day(first).slice(-8) === day(last).slice(-8) ? day(first).slice(0, -9) : day(first)} to ${day(last)}` : null], ["Papers", num(all.length)], ["Exam type", types.find((t) => t.id === s.assessment_type_id)?.name], ["Term", s.term]]} /></div>
        {!list.length ? <Empty art="no-exams" icon="exams" title={picked ? "No papers for this class yet" : "No papers yet"} /> : (
          <><PhonePapers rows={list.map((p) => ({ id: p.id, day: p.exam_date, name: p.subject?.name ?? "Paper", cls: nameOf(p.class_id), time: span(p.starts_at, p.ends_at) }))} heading={shortDay} onOpen={(id) => show({ kind: "paper", id })} />
          <table className={`max-lg:hidden! kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Date</th><th>Time</th><th className="max-lg:hidden">Class</th><th>Subject</th><th className="max-lg:hidden">Paper</th><th className="text-right max-lg:hidden">Marks</th><th className="max-lg:hidden">Note</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{list.map((p, i) => {
              const same = list[i - 1]?.exam_date === p.exam_date;
              return (
                <tr key={p.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show({ kind: "paper", id: p.id }); }}>
                  <th scope="row" className="whitespace-nowrap tabular-nums">{same ? <span className="sr-only">{shortDay(p.exam_date)}</span> : shortDay(p.exam_date)}</th>
                  <td className="whitespace-nowrap tabular-nums">{span(p.starts_at, p.ends_at)}</td>
                  <td className="whitespace-nowrap max-lg:hidden">{nameOf(p.class_id)}</td>
                  <td>{p.subject?.name}<span className="block lg:hidden">{nameOf(p.class_id)}</span></td>
                  <td className="max-lg:hidden">{kindOf(p)}</td>
                  <td className="text-right tabular-nums max-lg:hidden">{Number(p.max_marks)}</td>
                  <td className="max-lg:hidden"><span className="line-clamp-1">{p.note}</span></td>
                  <td className="kc-go"><OpenButton label={`Paper, ${p.subject?.name ?? ""}, ${nameOf(p.class_id)}`} open={paper?.id === p.id} onClick={() => show({ kind: "paper", id: p.id })} /></td>
                </tr>);
            })}</tbody>
          </table></>
        )}
      </>)}
      <SidePanel open={!!panel && (panel.kind !== "paper" || !!paper)} onClose={close} title={title}>
        {panel?.kind === "new" && <SessionForm s={null} types={types} onSaved={(id) => { setPanel(null); navigate(`/dashboard/exam-timetable?exam=${id}`); }} />}
        {panel?.kind === "settings" && s && <Settings key={s.id} s={s} types={types} papers={papers.length} onGone={() => { setPanel(null); navigate("/dashboard/exam-timetable"); }} />}
        {panel?.kind === "add" && s && <PaperForm key="add" session={s.id} classes={classes} byCourse={byCourse} subjects={subjects} papers={papers} startClass={picked ? Number(picked) : byCourse ? 0 : classes[0]?.id ?? 0} />}
        {paper && s && (canEdit
          ? <PaperForm key={paper.id} session={s.id} paper={paper} classes={classes} byCourse={byCourse} subjects={subjects} papers={papers} startClass={paper.class_id ?? 0} onGone={close} />
          : <FactsTable facts={[["Class", nameOf(paper.class_id)], ["Date", day(paper.exam_date)], ["Time", span(paper.starts_at, paper.ends_at)], ["Paper", kindOf(paper)], ["Marks", Number(paper.max_marks)], ["Note", paper.note]]} />)}
        {panel?.kind === "copy" && s && shown && <CopyPapers from={shown} classes={classes} papers={papers} sessionId={s.id} />}
        {panel?.kind === "cards" && s && <Cards s={s} papers={papers} sections={sections} byCourse={byCourse} school={school} verifyBase={verifyBase} HE={HE} />}
      </SidePanel>
    </div>
  );
}

function SessionForm({ s, types, onSaved }: { s: SessionView | null; types: Opt[]; onSaved?: (id?: number) => void }) {
  const [name, setName] = useState(s?.name ?? "");
  const [term, setTerm] = useState(s?.term ?? 1);
  const [typeId, setTypeId] = useState(s?.assessment_type_id ?? types[0]?.id ?? 0);
  const [instructions, setInstructions] = useState(s?.instructions ?? "");
  const [withhold, setWithhold] = useState(s?.withhold_fee_dues ?? false);
  const { pending, run, note } = useAct();
  const HE = useInst() !== "school";
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); let id: number | undefined; run(async () => { const r = await saveSession({ id: s?.id, name, term, typeId, instructions, withhold }); if (r.ok) id = r.id; return r.ok ? { ok: true } : r; }, () => onSaved?.(id)); }}>
      <Fld label="Exam name" htmlFor="ex-name"><Input id="ex-name" required value={name} placeholder="Half-Yearly Examination" onChange={(e) => setName(e.target.value)} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Term" htmlFor="ex-term"><Select id="ex-term" required value={term} onChange={(e) => setTerm(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>Term {n}</option>)}</Select></Fld>
        <Fld label="Exam type" htmlFor="ex-type"><Select id="ex-type" required value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Fld>
      </div>
      <Fld label={HE ? "Instructions on the hall ticket" : "Instructions on the admit card"} htmlFor="ex-ins"><Textarea id="ex-ins" rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Fld>
      <Checkbox checked={withhold} onChange={(e) => setWithhold(e.target.checked)} label={`Hold back ${HE ? "hall tickets" : "admit cards"} while fees are overdue`} help="Fees that fell due before the first paper" />
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Saving…" : s ? "Save" : "Create exam"}</Btn>
      {note}
    </form>
  );
}

function Settings({ s, types, papers, onGone }: { s: SessionView; types: Opt[]; papers: number; onGone: () => void }) {
  const [asking, setAsking] = useState(false);
  const { msg, setMsg, pending, run, note } = useAct();
  return (
    <div className="flex flex-col gap-8">
      <SessionForm s={s} types={types} />
      <section className="flex flex-wrap gap-2" aria-label="More for this exam">
        {s.published_at && <Btn disabled={pending} onClick={() => run(() => publishSession(s.id, false))}>Hide from families</Btn>}
        <Btn kind="danger" icon="trash" disabled={pending} onClick={() => { setMsg(null); setAsking(true); }}>Remove exam</Btn>
        {!asking && note && <div className="w-full">{note}</div>}
      </section>
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Remove ${s.name}?`} confirm={papers ? `Remove exam and ${count(papers, "paper")}` : "Remove exam"} onConfirm={() => run(() => deleteSession(s.id), onGone)} />
    </div>
  );
}

// One paper: adding goes on with the next subject and the next working day, as date sheets usually do.
function PaperForm({ session, paper, classes, byCourse, subjects, papers, startClass, onGone }: {
  session: number; paper?: PaperView; classes: ClassOpt[]; byCourse: boolean; subjects: Opt[]; papers: PaperView[]; startClass: number; onGone?: () => void;
}) {
  const [classId, setClassId] = useState(startClass);
  const [f, setF] = useState(paper
    ? { subjectId: paper.subject_id, date: paper.exam_date, start: hm(paper.starts_at), end: hm(paper.ends_at), max: String(Number(paper.max_marks)), note: paper.note ?? "", component: paper.component ?? "Theory", group: paper.optional_group ?? "" }
    : { subjectId: 0, date: "", start: "09:00", end: "12:00", max: "80", note: "", component: "Theory", group: "" });
  const [asking, setAsking] = useState(false);
  const { msg, setMsg, pending, run, note } = useAct();
  const put = (x: Partial<typeof f>) => { setMsg(null); setF({ ...f, ...x }); };
  const subjOpts = classId === 0 ? subjects : subjects.filter((x) => (classes.find((c) => c.id === classId)?.subjects ?? []).includes(x.id));
  const save = () => run(() => savePaper({ id: paper?.id ?? null, sessionId: session, classId: classId || null, subjectId: f.subjectId, date: f.date, start: f.start, end: f.end, max: f.max, note: f.note, component: f.component, group: f.group }), () => {
    if (paper) return;
    const have = papers.filter((p) => (classId === 0 ? p.class_id == null : p.class_id === classId));
    const next = subjOpts.find((x) => x.id !== f.subjectId && !have.some((p) => p.subject_id === x.id))?.id ?? 0;
    setF({ ...f, subjectId: next, date: nextDay(f.date), note: "", component: "Theory", group: "" });
  });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {paper ? <FactsTable facts={[["Class", classId ? classes.find((c) => c.id === classId)?.name : "By course"], ["Subject", paper.subject?.name]]} /> : <>
        {(classes.length > 1 || byCourse) && <Fld label="Class" htmlFor="pp-class"><Select id="pp-class" required value={classId} onChange={(e) => { setMsg(null); setClassId(Number(e.target.value)); setF({ ...f, subjectId: 0 }); }}>
          {byCourse && <option value={0}>By course</option>}{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>}
        <Fld label="Subject" htmlFor="pp-sub"><Select id="pp-sub" required value={f.subjectId || ""} onChange={(e) => put({ subjectId: Number(e.target.value) })}><option value="">Choose</option>{subjOpts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Fld>
      </>}
      <Fld label="Date" htmlFor="pp-date"><Input id="pp-date" required type="date" value={f.date} onChange={(e) => put({ date: e.target.value })} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Starts" htmlFor="pp-from"><Input id="pp-from" required type="time" value={f.start} onChange={(e) => put({ start: e.target.value })} /></Fld>
        <Fld label="Ends" htmlFor="pp-to"><Input id="pp-to" required type="time" value={f.end} onChange={(e) => put({ end: e.target.value })} /></Fld>
        <Fld label="Maximum marks" htmlFor="pp-max"><Input id="pp-max" required inputMode="decimal" value={f.max} onChange={(e) => put({ max: e.target.value })} /></Fld>
        <Fld label="Paper" htmlFor="pp-kind"><Select id="pp-kind" value={f.component} onChange={(e) => put({ component: e.target.value })}>{["Theory", "Practical", "Oral", "Project"].map((x) => <option key={x}>{x}</option>)}</Select></Fld>
      </div>
      <Fld label="Optional group" htmlFor="pp-group" hint="Only when students choose one of several, such as Language"><Input id="pp-group" value={f.group} onChange={(e) => put({ group: e.target.value })} /></Fld>
      <Fld label="Note" htmlFor="pp-note"><Input id="pp-note" value={f.note} onChange={(e) => put({ note: e.target.value })} /></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" kind="primary" disabled={pending || !f.subjectId}>{pending ? "Saving…" : paper ? "Save" : "Add paper"}</Btn>
        {paper && <Btn kind="danger" icon="trash" disabled={pending} onClick={() => { setMsg(null); setAsking(true); }}>Remove</Btn>}
      </div>
      {!asking && note}
      {paper && <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Remove the ${paper.subject?.name ?? ""} paper?`} confirm="Remove paper" onConfirm={() => run(() => deletePaper(paper.id), onGone)} />}
    </form>
  );
}

function CopyPapers({ from, classes, papers, sessionId }: { from: ClassOpt; classes: ClassOpt[]; papers: PaperView[]; sessionId: number }) {
  const [toId, setToId] = useState("");
  const { pending, run, setMsg, note } = useAct();
  const own = papers.filter((p) => p.class_id === from.id);
  const to = classes.find((c) => String(c.id) === toId);
  const copy = () => to && run(async () => {
    const have = papers.filter((p) => p.class_id === to.id);
    const todo = own.filter((p) => to.subjects.includes(p.subject_id) && !have.some((h) => h.subject_id === p.subject_id && (h.component ?? "Theory") === (p.component ?? "Theory")));
    let done = 0; let fail = "";
    for (const p of todo) {
      const r = await savePaper({ id: null, sessionId, classId: to.id, subjectId: p.subject_id, date: p.exam_date, start: hm(p.starts_at), end: hm(p.ends_at), max: String(Number(p.max_marks)), note: p.note ?? "", component: p.component ?? "Theory", group: p.optional_group ?? "" });
      if (r.ok) done++; else fail = r.error ?? "";
    }
    const skipped = own.length - todo.length;
    const text = `${count(done, "paper")} copied to ${to.name}.${skipped ? ` ${skipped} skipped: already set there, or ${to.name} does not have the subject.` : ""}`;
    return fail ? { ok: false, error: `${text} Not copied: ${fail}` } : { ok: true, message: text };
  });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); copy(); }}>
      <FactsTable facts={[["From", from.name], ["Papers", own.length]]} />
      <Fld label="To" htmlFor="cp-to"><Select id="cp-to" required value={toId} onChange={(e) => { setMsg(null); setToId(e.target.value); }}><option value="">Choose a class</option>{classes.filter((c) => c.id !== from.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || !to}>{pending ? "Copying…" : `Copy ${count(own.length, "paper")}`}</Btn>
      {note}
    </form>
  );
}

type Named = { name: string; reason: string }[];
function Cards({ s, papers, sections, byCourse, school, verifyBase, HE }: { s: SessionView; papers: PaperView[]; sections: SectionOpt[]; byCourse: boolean; school: string; verifyBase: string; HE: boolean }) {
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? 0);
  const [withheld, setWithheld] = useState<Named>([]);
  const [debarred, setDebarred] = useState<Named>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // one section's cards as one PDF; returns what happened so "Every section" can add it up
  const admitFor = async (sec: { id: number; label: string; classId: number }): Promise<{ ok: boolean; text: string; count: number; withheld: { name: string; reason: string }[]; debarred: { name: string; reason: string }[]; noPic: number }> => {
    const none = { count: 0, withheld: [], debarred: [], noPic: 0 };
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
      setMsg({ ok: true, text: `Preparing ${sec.label} (${i + 1}/${withPapers.length})…` });
      const r = await admitFor(sec);
      wh.push(...r.withheld); db.push(...r.debarred);
      if (r.ok) { count += r.count; noPic += r.noPic; files++; } else skipped.push(r.text);
    }
    setWithheld(wh); setDebarred(db);
    setMsg({ ok: !noPic && !skipped.length, text: `${cardWord(count)} downloaded in ${files} file${files === 1 ? "" : "s"}, one per section.${photoNote(noPic)}${skipped.length ? ` Skipped: ${skipped.slice(0, 3).join(" ")}${skipped.length > 3 ? ` and ${skipped.length - 3} more` : ""}` : ""}` });
  });

  const printAll = () => start(async () => {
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

  const lists: [string, Named][] = [[`Held back (${withheld.length})`, withheld], [`Some papers debarred (${debarred.length})`, debarred]];
  return (
    <div className="flex flex-col gap-6">
      <Fld label="Section" htmlFor="tk-sec"><Select id="tk-sec" value={sectionId} onChange={(e) => setSectionId(Number(e.target.value))}>{sections.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" icon="download-simple" disabled={pending} onClick={printAdmit}>{pending ? "Preparing…" : "Download"}</Btn>
        {!byCourse && withPapers.length > 1 && <Btn disabled={pending} onClick={printEvery}>All {withPapers.length} sections with papers</Btn>}
        {byCourse && <Btn disabled={pending} onClick={printAll}>All candidates</Btn>}
      </div>
      {s.withhold_fee_dues && <Chip>Held back while fees are overdue</Chip>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      {lists.map(([title, rows]) => rows.length > 0 && (
        <section key={title}><h3 className="mb-2 text-[15.5px] font-semibold">{title}</h3><FactsTable facts={rows.map((w) => [w.name, w.reason || "Held back"])} /></section>
      ))}
    </div>
  );
}
