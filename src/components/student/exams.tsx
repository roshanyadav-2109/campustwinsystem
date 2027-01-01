"use client";
// Exam timetable for a student and their parent: the papers of one exam in a table, with the hall ticket (admit card in schools)
// as the page's one main button. While registration is open it stands first; an exam that was missed has its own table below.
import { useEffect, useState } from "react";
import Link from "@/components/ui/hover-link";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Card, Filter, FilterBar } from "@/ui/parts";
import { Choices, FactsTable, Icon, SidePanel, Sign, StateButton } from "@/ui/kit";
import { downloadPdf } from "@/lib/pdf";
import { admitCardPdf } from "@/components/exams/admit-pdf";
import { admitCards } from "@/app/dashboard/exam-timetable/actions";
import { studentPhotos } from "@/app/dashboard/photos-action";
import { applyBacklog, askLateRegistration, registerMe, type ExamWindow, type Offer } from "@/app/dashboard/exam-timetable/registration-actions";
import { askExamAbsence, signAbsenceProof, type MyAbsence } from "@/app/dashboard/exam-cell/absence-actions";
import type { PaperView, SessionView } from "@/components/exams/exams-desk";
import { None } from "./record-list";
import { SubjectMark } from "@/phone/subject";
import { FilePick } from "./file-pick";
import { day, Line, money, Notice, Records, State, useAct } from "./records";

type Kid = { id: number; name: string; sectionId: number; classId: number };
type Shortage = { exam: number; held: string | null; barred: { subject_id: number; subject: string; reason: string }[] };
const KIND: Record<string, string> = { improvement: "Improvement exam", supplementary: "Supplementary exam" };
/** "10 am", "1.30 pm" */
const clock = (t: string | null) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `.${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`; };
const hours = (p: { starts_at: string; ends_at: string }) => `${clock(p.starts_at)} to ${clock(p.ends_at)}`;
const absKey = (a: MyAbsence) => `a${a.session_id}-${a.exam_date}-${a.starts_at}`;

export function StudentExams({ higherEd, parent, family, kid, sessions, papers, offers, windows, absences, canAsk, school, verifyBase, today }: {
  higherEd: boolean; parent: boolean; /** a parent with several children */ family: { id: number; name: string }[]; kid: Kid | null; sessions: SessionView[]; papers: PaperView[]; offers: Offer[]; windows: ExamWindow[]; absences: MyAbsence[];
  canAsk: boolean; school: string; verifyBase: string; today: string;
}) {
  const act = useAct();
  const ticket = higherEd ? "hall ticket" : "admit card";
  const of = (id: number) => papers.filter((p) => p.session_id === id);
  const exams = sessions.filter((s) => of(s.id).length > 0);
  // the exam to open on: the next one to be sat, else the last one there was
  const lastDay = (id: number) => of(id).reduce((d, p) => (p.exam_date > d ? p.exam_date : d), "");
  const coming = exams.filter((s) => lastDay(s.id) >= today).sort((a, b) => lastDay(a.id).localeCompare(lastDay(b.id)))[0];
  const first = coming ?? [...exams].sort((a, b) => lastDay(b.id).localeCompare(lastDay(a.id)))[0];
  const [picked, setPicked] = useState<number | null>(null);
  const exam = exams.find((s) => s.id === picked) ?? first ?? null;
  const mine = exam ? of(exam.id) : [];

  // colleges: papers barred for short attendance, and a hall ticket held back, are said before anyone asks for it
  const [found, setFound] = useState<Shortage | null>(null);
  const ask = higherEd && exam?.kind === "regular" ? exam.id : null, kidId = kid?.id, sectionId = kid?.sectionId;
  useEffect(() => {
    if (!ask || !kidId || !sectionId) return;
    let live = true;
    admitCards(ask, sectionId, kidId).then((r) => { if (live && r.ok && r.rows[0]) setFound({ exam: ask, held: r.rows[0].withheld ? r.rows[0].reason : null, barred: r.rows[0].barred ?? [] }); }, () => {});
    return () => { live = false; };
  }, [ask, kidId, sectionId]);
  const short = found && found.exam === exam?.id ? found : null;
  const barred = new Set((short?.barred ?? []).map((b) => b.subject_id));

  const getTicket = () => act.make(async () => {
    if (!exam || !kid) return;
    const r = await admitCards(exam.id, kid.sectionId, kid.id);
    if (!r.ok) return r.error;
    const row = r.rows[0];
    if (!row) return `Your ${ticket} isn't ready yet`;
    if (row.withheld) return `Your ${ticket} is on hold: ${row.reason}. Please contact your office.`;
    const photo = (await studentPhotos([kid.id]))[kid.id] ?? null, bar = (row.barred ?? []).map((b) => b.subject_id);
    await downloadPdf(admitCardPdf({
      exam: exam.name, school, student: row.student_name, admissionNo: row.admission_no, roll: row.roll_no, classLabel: row.class_label, instructions: exam.instructions, photo,
      papers: mine.filter((p) => !row.subject_ids || row.subject_ids.includes(p.subject_id)).map((p) => ({ date: p.exam_date, start: p.starts_at, end: p.ends_at, subject: p.subject?.name ?? "", note: bar.includes(p.subject_id) ? "Debarred" : p.note })),
      higherEd, verifyUrl: verifyBase + row.verify_token,
    }));
  });

  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<"medical" | "duty">("medical");
  const [why, setWhy] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); if (k !== open) { setKind("medical"); setWhy(""); setFile(null); } setOpen(k); };
  const problem = act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>;

  const periods = [...new Map(offers.map((o) => [o.session_id, o])).values()];
  const offerWord = (o: Offer, regular: boolean) => o.mine === "applied" ? <State kind="ok" word="Applied" full /> : o.mine === "repeat" ? (regular ? "Taking again" : "Taking the course again") : o.mine ? (parent ? "Taking" : "Yours") : "No";

  const absState = (a: MyAbsence, full?: boolean) => a.status === "pending" ? <State kind="word" word="Under review by the exam cell" /> : a.status === "rejected" ? <State kind="no" word="Not accepted" full={full} />
    : a.outcome === "re_exam" ? <State kind="ok" word="Special exam" full /> : a.outcome === "free_supp" ? <State kind="ok" word="Next supplementary is free" full />
    : a.can_ask ? <State kind="act" word={canAsk ? `Send proof by ${day(a.last_day)}` : `Student sends proof by ${day(a.last_day)}`} /> : null;

  const panel = (() => {
    if (!open) return null;
    if (open[0] === "p") {
      const s = periods.find((x) => `p${x.session_id}` === open);
      if (!s) return null;
      const rows = offers.filter((o) => o.session_id === s.session_id).sort((a, b) => Number(!!b.mine) - Number(!!a.mine));
      return { title: `Papers in ${s.session_name}`, body: (
        <table className="kc-table w-full text-left">
          <thead><tr><th>Day</th><th>Paper</th><th>{parent ? "The student" : "Yours"}</th></tr></thead>
          <tbody>{rows.map((o) => <tr key={`${o.course_id}-${o.exam_date}-${o.starts_at}`}><td>{day(o.exam_date)}<br />{hours(o)}</td><td>{o.course_name}<br />{o.course_code}</td><td>{offerWord(o, s.kind === "regular")}</td></tr>)}</tbody>
        </table>
      ) };
    }
    const a = absences.find((x) => absKey(x) === open);
    if (!a) return null;
    const may = !a.request_id && a.can_ask && canAsk;
    return {
      title: a.papers ?? "Paper",
      body: (
        <>
          <FactsTable facts={[["Exam", a.session_name], ["Day", day(a.exam_date)], ["Time", clock(a.starts_at)], ["Status", absState(a, true)], ["Special exam", a.outcome === "re_exam" && `${day(a.re_exam_on)}${a.re_exam_at ? `, ${clock(a.re_exam_at)}` : ""}`], ["Place", a.re_exam_place], ["Attempt", a.outcome === "free_supp" && "Counted as the first"], ["Reason given", a.kind && (a.kind === "medical" ? "Medical" : "Duty for the institution")], ["Note", a.decision_note]]} />
          {may && (
            <div className="mt-6 space-y-5">
              <Choices label="Why absent" options={[{ value: "medical", label: "Medical" }, { value: "duty", label: "Duty for the institution" }]} value={kind} onChange={([v]) => setKind(v as "medical" | "duty")} />
              <Field label="What happened" htmlFor="ab-why"><Textarea id="ab-why" required rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
              <Field label={kind === "medical" ? "Medical certificate" : "Letter for the duty"} hint="PDF, JPG or PNG"><FilePick label={kind === "medical" ? "Medical certificate" : "Letter for the duty"} required file={file} onPick={setFile} accept="application/pdf,image/jpeg,image/png" disabled={act.pending} /></Field>
            </div>
          )}
          {problem}
        </>
      ),
      foot: may ? <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send proof" working="Sending" done="Sent" disabled={!file || why.trim().length < 2} onClick={() => file && kid && act.run(async () => {
        const s = await signAbsenceProof(kid.id, file.type, file.size);
        if (!s.ok) return s;
        const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
        if (!put.ok) return { ok: false, error: "Upload failed. Please try again." };
        return askExamAbsence({ studentId: kid.id, sessionId: a.session_id, examDate: a.exam_date, startsAt: a.starts_at, kind, reason: why, fileKey: s.key });
      }, () => setOpen(null), "Proof sent")} /> : undefined,
    };
  })();

  const oneMax = [...new Set(mine.map((p) => p.max_marks))];
  return (
    <div>
      <PageHeader title="Exam timetable" actions={exam && <Button disabled={act.pending} onClick={getTicket}><Icon name="download-simple" size={18} />{higherEd ? "Hall ticket" : "Admit card"}</Button>} />
      {(family.length > 1 || exams.length > 1) && (
        <FilterBar label="What to show">
          {family.length > 1 && <Filter label="Student" items={family.map((k) => ({ href: `/dashboard/exam-timetable?child=${k.id}`, label: k.name, active: k.id === kid?.id }))} />}
          {exams.length > 1 && <Filter label="Exam" value={String(exam?.id ?? "")} options={[...exams].reverse().map((s) => ({ value: String(s.id), label: s.name }))} onChange={(v) => { act.setProblem(null); setPicked(Number(v)); }} />}
        </FilterBar>
      )}
      {!open && act.problem && <Line bad>{act.problem}</Line>}
      {short?.held && !act.problem && <Line bad>The hall ticket is held back: {short.held}. Please contact the office.</Line>}
      {short && short.barred.map((b) => <Line key={b.subject_id} bad>{b.reason}</Line>)}
      {short && short.barred.length > 0 && <Line>{parent ? "The student" : "You"} may sit the other papers. If this is wrong, ask {parent ? "the" : "your"} department or the exam department.</Line>}

      {kid && periods.map((s) => s.kind === "regular" && <Register key={s.session_id} s={s} w={windows.find((x) => x.session_id === s.session_id)} rows={offers.filter((o) => o.session_id === s.session_id)} kidId={kid.id} parent={parent} onPapers={() => show(`p${s.session_id}`)} open={open === `p${s.session_id}`} />)}

      {exam ? (
        <Records key={exam.id} title={exam.name} named={exams.length === 1} rows={mine} rowKey={(p) => String(p.id)} name={(p) => p.subject?.name ?? "Paper"} none="" page={40}
          phone={(p) => ({ title: p.subject?.name ?? "Paper", pic: <SubjectMark name={p.subject?.name ?? "Paper"} />, on: p.exam_date, line: [hours(p), p.note].filter(Boolean).join(", "), chips: [ barred.has(p.subject_id) && { text: "Debarred", tone: "bad" }] })}
          cols={[
            { head: "Day", cell: (p) => day(p.exam_date), width: "20%" },
            { head: "Time", cell: hours, width: "22%" },
            { head: "Paper", cell: (p) => p.subject?.name, lead: true },
            ...(mine.some((p) => p.note) ? [{ head: "Note", cell: (p: PaperView) => p.note, width: "18%" }] : []),
            ...(barred.size ? [{ head: "Allowed", cell: (p: PaperView) => barred.has(p.subject_id) ? <State kind="no" word="Debarred" full /> : <State kind="ok" word="Allowed" />, align: "c" as const, width: "14%" }] : []),
            { head: "Maximum marks", cell: (p) => p.max_marks, align: "c", width: oneMax.length === 1 ? "15%" : "16%" },
          ]} />
      ) : <None art="no-exams">{higherEd ? "Exam timetable isn't out yet" : "Date sheet isn't out yet"}</None>}

      {kid && periods.filter((s) => s.kind !== "regular").map((s) => {
        const all = offers.filter((o) => o.session_id === s.session_id), yours = all.filter((o) => o.mine);
        return (
          <Records key={s.session_id} title={s.session_name} named rows={yours} rowKey={(o) => `${o.course_id}-${o.exam_date}-${o.starts_at}`} name={(o) => o.course_name} none={parent ? "This student has no papers in this exam" : "You don't have any papers in this exam"}
            right={<>
              <span className="self-center">{[KIND[s.kind] ?? "Supplementary exam", s.fee && `${money(s.fee)} a course`, s.closes && `apply by ${day(s.closes)}`].filter(Boolean).join(", ")}</span>
              {all.length > yours.length && <Button size="sm" variant="subtle" aria-expanded={open === `p${s.session_id}`} onClick={() => show(`p${s.session_id}`)}>All papers</Button>}
            </>}
            cols={[
              { head: "Day", cell: (o) => day(o.exam_date), width: "16%" },
              { head: "Time", cell: hours, width: "20%" },
              { head: "Paper", cell: (o) => o.course_name, lead: true },
              { head: "Code", cell: (o) => o.course_code, width: "14%" },
            ]}
            act={{ head: "Apply", width: "24%", cell: (o) => o.mine === "applied" ? <State kind="ok" word="Applied" full /> : o.mine === "backlog" && o.course_id ? <Button size="sm" variant="subtle" disabled={act.pending} onClick={() => act.run(() => applyBacklog(s.session_id, kid.id, o.course_id!))}>Apply</Button>
              : o.mine === "repeat" ? "Taking the course again" : o.mine === "improve" ? <Link prefetch={false} href="/dashboard/results" className="underline underline-offset-[3px]">Apply in Results</Link> : null }} />
        );
      })}

      {absences.length > 0 && (
        <Records title="Absent in an exam" named rows={absences} rowKey={absKey} name={(a) => a.papers ?? "Paper"} none="" open={open} onOpen={show}
          phone={(a) => ({ title: a.papers ?? "Paper", line: absState(a, true), act: a.can_ask && canAsk && !a.request_id ? "Send proof" : "View", chips: [{ text: day(a.exam_date) }, { text: clock(a.starts_at) }, { text: a.session_name }] })}
          cols={[
            { head: "Day", cell: (a) => day(a.exam_date), width: "16%" },
            { head: "Time", cell: (a) => clock(a.starts_at), width: "12%" },
            { head: "Paper", cell: (a) => a.papers ?? "Paper", lead: true },
            { head: "Exam", cell: (a) => a.session_name, width: "24%" },
            { head: "Status", cell: (a) => absState(a), width: "26%" },
          ]} />
      )}
      <SidePanel open={!!panel} title={panel?.title ?? ""} onClose={() => show(null)} foot={panel && "foot" in panel ? panel.foot : undefined}>{panel?.body}</SidePanel>
      <Notice said={act.said?.ok ? act.said : null} onClose={act.hush} />
    </div>
  );
}

// Registering for a regular exam, on time, late with a fine, or very late with a reason and an approval.
function Register({ s, w, rows, kidId, parent, onPapers, open }: { s: Offer; w?: ExamWindow; rows: Offer[]; kidId: number; parent: boolean; onPapers: () => void; open: boolean }) {
  const act = useAct();
  const [why, setWhy] = useState("");
  const tier = w?.tier ?? "normal", yours = rows.filter((o) => o.mine);
  const papers = <Button size="sm" variant="subtle" aria-expanded={open} onClick={onPapers}>All papers</Button>;
  if (s.registered) return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <span className="kc-word"><Sign kind="ok" size={18} />Registered for {s.session_name}{w?.reg_fine ? `, late fine ${money(w.reg_fine)}` : ""}</span>{papers}
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
  const waiting = tier !== "normal" && tier !== "late" && w?.request_status === "pending", closed = tier === "closed" && !waiting, very = tier === "super_late" && !waiting;
  return (
    <div className="mb-9 grid items-start gap-3 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]">
      <Card title={`Register for ${s.session_name}`}>
        <FactsTable facts={[["Last day", tier === "normal" && day(s.closes)], [tier === "late" ? "Late until" : "Very late until", (tier === "late" || very) && day(w?.until_day)], ["Exam fee", s.fee ? money(s.fee) : null], [tier === "late" ? "Late fine" : "Fine", !closed && tier !== "normal" && w ? `${money(w.fine)}, with the exam fee` : null],
          ["Approval", very && "From the principal or the Controller of Examinations"], ["Status", waiting ? "Request sent. Waiting for approval" : closed ? <State kind="no" word="Registration closed" full /> : null], ["Last request", (very || closed) && w?.request_status === "rejected" && `Not approved${w.request_note ? `: ${w.request_note}` : ""}`]]} />
        {very && <div className="mt-5"><Field label={parent ? "Why is this late" : "Why are you late"} htmlFor={`late-${s.session_id}`}><Textarea id={`late-${s.session_id}`} required rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></Field></div>}
        {act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>}
        {!waiting && !closed && (very
          ? <StateButton className="mt-6" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Ask to register" working="Sending" done="Sent" disabled={why.trim().length < 2} onClick={() => act.run(() => askLateRegistration(s.session_id, kidId, why), () => setWhy(""))} />
          : <StateButton className="mt-6" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready={tier === "late" ? `Register late, fine ${money(w!.fine)}` : "Register"} working="Registering" done="Registered" onClick={() => act.run(() => registerMe(s.session_id, kidId))} />)}
      </Card>
      <Card title={parent ? "The student's papers" : "Your papers"} right={rows.length > Math.min(yours.length, 6) ? papers : undefined}>
        {yours.length ? <FactsTable facts={yours.slice(0, 6).map((o) => [day(o.exam_date), o.mine === "repeat" ? `${o.course_name}, taking again` : o.course_name])} /> : <p>None of {parent ? "the student's" : "your"} courses has a paper here.</p>}
      </Card>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
