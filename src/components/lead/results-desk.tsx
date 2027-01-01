"use client";
// Results of one section in one semester. The head, the office, deans and HoDs of a college see what is published; whoever may
// publish (the exam cell, or the office where there is none) also publishes, revises and holds back from here.
import { StudentFace } from "@/ui/student-name";
import { useState } from "react";
import { Notice, Records, State, num, useAct } from "@/components/student/records";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { downloadPdfBook } from "@/lib/pdf";
import { gradeCardPdf } from "@/components/courses/grade-card-pdf";
import { tabulationPdf, tabulationSheet } from "@/components/lead/tabulation";
import { holdResult, publishResults, rankList, sectionGradeCards, studentNumbers } from "@/app/dashboard/results/actions";
import { CutOffs } from "@/components/lead/cut-offs";
import { Face, Btn, Filter, FilterBar, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Insight, InsightRow, SidePanel } from "@/ui/kit";

export type PreviewRow = { student_id: number; student_name: string; roll_no: number | null; course_id: number; course_code: string; course_name: string; credits: number;
  cia: number | null; cia_max: number | null; ese: number | null; ese_max: number | null; percent: number | null; grade: string | null; point: number | null; passed: boolean | null; status: string; /** where the rows were read with the students */ photo?: string | null; gender?: string | null };
type Published = { sgpa: number | null; cgpa: number | null; withheld_reason: string | null };
type Person = { id: number; photo?: string | null; gender?: string | null; name: string; roll: number | null; list: PreviewRow[]; sgpa: number | null; pub: Published | undefined; missing: number; failed: PreviewRow[] };
type Rank = { rank: number; student_name: string; admission_no: string; programme: string; sgpa: number; semester_no: number | null };
type Pick = { href: string; label: string; active: boolean }[];

/** no grade yet: marks missing, no scheme, or relative grading whose cut-offs are not fixed (1083) */
const UNGRADED = new Set(["incomplete", "no_scheme", "no_cut"]);
const people = (rows: PreviewRow[], published: Record<number, Published>): Person[] => [...new Set(rows.map((r) => r.student_id))].map((id) => {
  const list = rows.filter((r) => r.student_id === id), credits = list.reduce((a, r) => a + Number(r.credits), 0);
  const whole = !list.some((r) => UNGRADED.has(r.status));
  return { id, photo: list[0].photo, gender: list[0].gender, name: list[0].student_name, roll: list[0].roll_no, list, pub: published[id], missing: list.filter((r) => r.status === "incomplete").length,
    failed: list.filter((r) => r.status === "fail" || r.status === "absent"), sgpa: whole && credits ? list.reduce((a, r) => a + Number(r.credits) * Number(r.point ?? 0), 0) / credits : null };
});
const stateOf = (p: Person) => (p.pub?.withheld_reason ? "held" : p.pub ? "out" : p.missing ? "missing" : "wait");
const outOf = (v: number | null, max: number | null) => (v == null ? "" : `${num(v)}/${num(max)}`);

export function ResultsDesk({ semesterId, sectionId, semesters, sections, rows, published, canPublish, viewOnly, note, verifyBase, signers, relative }: {
  semesterId: number; sectionId: number; semesters: Pick; sections: Pick; rows: PreviewRow[]; published: Record<number, Published>;
  canPublish: boolean; /** sees published results only */ viewOnly: boolean; /** who runs or publishes these exams, when it is not this person */ note?: React.ReactNode; verifyBase: string; signers: string[]; /** some grading here goes by the spread of the class (1083) */ relative?: boolean;
}) {
  const { pending, run, make, problem, setProblem, said, hush } = useAct();
  const [open, setOpen] = usePanelOpen<string>(null);
  const [side, setSide] = usePanelOpen<"revise" | "rank" | "tab" | "cuts">(null);
  const [show, setShow] = useState("");
  const [reason, setReason] = useState("");
  const all = people(rows, published), out = Object.keys(published).length > 0;
  const failed = all.filter((p) => p.failed.length).length, held = all.filter((p) => p.pub?.withheld_reason).length, missing = all.filter((p) => p.missing).length;
  const list = all.filter((p) => !show || (show === "failed" ? p.failed.length > 0 : stateOf(p) === show));
  const now = all.find((p) => String(p.id) === open) ?? null;
  const waiting = [...new Set(rows.filter((r) => r.status === "no_cut").map((r) => r.course_code))];
  const noScheme = rows.some((r) => r.status === "no_scheme");
  const tabulate = (as: "pdf" | "sheet") => make(async () => {
    const no = await studentNumbers(all.map((p) => p.id));
    const o = { students: all.map((p) => ({ ...p, number: no[p.id] ?? "" })), semester: semesters.find((s) => s.active)?.label.replace(" (current)", "") ?? "", section: sections.find((s) => s.active)?.label ?? "" };
    if (as === "sheet") tabulationSheet(o); else await tabulationPdf({ ...o, draft: all.some((p) => !p.pub), signers });
  });
  const openRow = (k: string | null) => { setProblem(null); setReason(""); setOpen(k); };

  return (
    <>
      <PageHead title="Results">
        <Btn onClick={() => setSide("rank")}>Rank list</Btn>
        {all.length > 0 && <Btn onClick={() => { setProblem(null); setSide("tab"); }}>Tabulation register</Btn>}
        {relative && canPublish && <Btn onClick={() => setSide("cuts")}>Grade cut-offs</Btn>}
        <Btn icon="download" disabled={pending || !out} onClick={() => make(async () => {
          const r = await sectionGradeCards(semesterId, sectionId);
          if (!r.ok) return r.error;
          if (!r.cards.length) return "No published results yet";
          await downloadPdfBook(r.cards.map((c) => gradeCardPdf(c, verifyBase + c.token, signers)), "Grade cards");
        })}>Grade cards</Btn>
        {canPublish && out && <Btn onClick={() => { setProblem(null); setReason(""); setSide("revise"); }}>Revise published</Btn>}
        {canPublish && <Btn kind="primary" disabled={pending || !all.length} onClick={() => run(() => publishResults(semesterId, sectionId))}>Publish results</Btn>}
      </PageHead>
      {problem && !now && side === null && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      {note && <p className="mb-4">{note}</p>}
      {noScheme && <div className="mb-4"><Note ok={false}>No evaluation scheme. Choose one in Settings, Evaluation and grading.</Note></div>}
      {waiting.length > 0 && <div className="mb-4"><Note ok={false}>{`Grade cut-offs are not fixed for ${waiting.join(", ")}, so the results of these students cannot be published yet.`}</Note></div>}
      {all.length > 0 && <InsightRow>
        <Insight title="Students" figure={all.length} />
        <Insight title="Failed in a course" figure={failed} bad={failed > 0} word={`/${all.length}`} />
        {!viewOnly && <Insight title="Published" figure={all.filter((p) => p.pub).length} word={`/${all.length}`} />}
        {(viewOnly || !missing) ? <Insight title="Held back" figure={held} bad={held > 0} /> : <Insight title="Marks missing" figure={missing} bad word={`/${all.length}`} />}
      </InsightRow>}
      <Records<Person> art="no-results" title="Results" rows={list} page={70} rowKey={(p) => String(p.id)} name={(p) => p.name} open={open} onOpen={openRow}
        none={all.length ? "Nothing matches these filters." : viewOnly ? "No published results for this section yet" : "No registrations in this section"}
        bar={<FilterBar clear={show ? () => setShow("") : null}>
          <Filter label="Semester" items={semesters} /><Filter label="Section" items={sections} />
          {all.length > 0 && <Filter label="Show" value={show} changed={!!show} onChange={setShow} options={[{ value: "", label: "Everyone" }, { value: "failed", label: "Failed in a course" }, { value: "held", label: "Held back" }, ...(viewOnly ? [] : [{ value: "wait", label: "Not published" }, { value: "missing", label: "Marks missing" }])]} />}
        </FilterBar>}
        cols={[
          { head: "Roll", width: "8%", cell: (p) => p.roll ?? "" }, { head: "Student", lead: true, width: "28%", cell: (p) => <span className="flex items-center gap-3">{p.photo !== undefined ? <Face name={p.name} photo={p.photo} gender={p.gender} size={28} /> : <StudentFace id={p.id} name={p.name} />}{p.name}</span> },
          { head: "Failed in", cell: (p) => p.failed.map((r) => r.course_code).join(", ") },
          { head: "SGPA", align: "r", width: "10%", cell: (p) => { const v = p.pub?.sgpa ?? p.sgpa; return v == null ? "" : Number(v).toFixed(2); } },
          { head: "CGPA", align: "r", width: "10%", cell: (p) => (p.pub?.cgpa == null ? "" : Number(p.pub.cgpa).toFixed(2)) },
          { head: "Published", align: "c", width: "17%", cell: (p) => { const s = stateOf(p); return s === "held" ? <State kind="act" word="Held back" /> : s === "out" ? <State kind="ok" word="Published" /> : <State kind="word" word={s === "missing" ? "Marks missing" : "Not yet"} />; } },
        ]} />

      <SidePanel open={!!now} onClose={() => openRow(null)} title={now?.name ?? ""}>
        {now && <div key={now.id} className="space-y-6">
          <Facts facts={[["Roll", now.roll], ["SGPA", now.pub?.sgpa != null ? Number(now.pub.sgpa).toFixed(2) : now.sgpa?.toFixed(2)], ["CGPA", now.pub?.cgpa != null ? Number(now.pub.cgpa).toFixed(2) : null],
            ["SGPA from the marks now", now.pub?.sgpa != null && now.sgpa != null && now.sgpa.toFixed(2) !== Number(now.pub.sgpa).toFixed(2) ? now.sgpa.toFixed(2) : null], ["Held back", now.pub?.withheld_reason]]} />
          <ul className="space-y-2">{now.list.map((r) => {
            const bad = r.status === "fail" || r.status === "absent";
            return (
              <li key={r.course_id} className="rounded-[8px] bg-panel px-5 py-4">
                <div className="flex items-start justify-between gap-3 font-semibold"><span>{r.course_name}</span><span className={bad ? "text-[var(--k-alert)]" : ""}>{r.status === "incomplete" ? "" : r.status === "absent" ? "Absent" : r.grade}</span></div>
                <Facts facts={[["Code", r.course_code], ["Credits", num(r.credits)], ["Internal marks", outOf(r.cia, r.cia_max)], ["End-semester exam", r.status === "absent" ? "Absent" : outOf(r.ese, r.ese_max)], ["Total", r.percent == null ? null : `${num(r.percent)}%`], ["Grade point", r.status === "incomplete" ? null : num(r.point)], ["Missing", r.status === "incomplete" ? "Marks" : null]]} />
              </li>);
          })}</ul>
          {canPublish && now.pub && (now.pub.withheld_reason
            ? <div className="space-y-3">{problem && <Note ok={false}>{problem}</Note>}<Btn kind="primary" disabled={pending} onClick={() => run(() => holdResult(semesterId, now.id, ""), () => openRow(null))}>Release the result</Btn></div>
            : <div className="space-y-3">
              <Fld label="Reason to hold this result back" htmlFor="rd-hold"><Input required id="rd-hold" value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
              {problem && <Note ok={false}>{problem}</Note>}
              <Btn disabled={pending || !reason.trim()} onClick={() => run(() => holdResult(semesterId, now.id, reason), () => openRow(null))}>Hold back</Btn>
            </div>)}
        </div>}
      </SidePanel>

      <SidePanel open={side === "revise"} onClose={() => setSide(null)} title="Revise published results"
        foot={<Btn kind="primary" disabled={pending || !reason.trim()} onClick={() => run(() => publishResults(semesterId, sectionId, reason), () => { setReason(""); setSide(null); })}>{pending ? "Working" : "Revise"}</Btn>}>
        <div className="space-y-5">
          <p>The published results are worked out again from the marks as they are now. The earlier ones are kept.</p>
          <Fld label="Reason" htmlFor="rd-why"><Input required id="rd-why" value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          {problem && <Note ok={false}>{problem}</Note>}
        </div>
      </SidePanel>
      <SidePanel open={side === "tab"} onClose={() => setSide(null)} title="Tabulation register">
        <div className="space-y-5">
          <p>Every student against every course, with SGPA, CGPA and result.</p>
          {all.some((p) => !p.pub) && <Note ok={false}>Not every result is published, so the print says draft.</Note>}
          {problem && <Note ok={false}>{problem}</Note>}
          <div className="flex flex-wrap gap-2"><Btn kind="primary" icon="printer" disabled={pending} onClick={() => tabulate("pdf")}>{pending ? "Making" : "Print"}</Btn><Btn icon="download" disabled={pending} data-excel="" onClick={() => tabulate("sheet")}>Excel</Btn></div>
        </div>
      </SidePanel>
      <SidePanel open={side === "cuts"} onClose={() => setSide(null)} title="Grade cut-offs">{side === "cuts" && <CutOffs key={semesterId} semesterId={semesterId} />}</SidePanel>
      <SidePanel open={side === "rank"} onClose={() => setSide(null)} title="Rank list">{side === "rank" && <Ranks key={semesterId} semesterId={semesterId} />}</SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}

// The semester's rank list (every course passed first time, no grace marks; ties share a rank): the top 10 of a programme and semester.
function Ranks({ semesterId }: { semesterId: number }) {
  const [rows, setRows] = useState<Rank[] | null>(null);
  const [group, setGroup] = useState("");
  const { pending, make, problem } = useAct();
  const key = (r: Rank) => `${r.programme}|${r.semester_no ?? ""}`;
  const groups = rows ? [...new Set(rows.map(key))] : [], on = groups.includes(group) ? group : groups[0];
  if (!rows) return (
    <div className="space-y-4">
      <p>The top ten of each programme and semester: every course passed the first time, without grace marks.</p>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn kind="primary" disabled={pending} onClick={() => make(async () => { setRows((await rankList(semesterId)) as Rank[]); })}>{pending ? "Working" : "Show the ranks"}</Btn>
    </div>
  );
  if (!rows.length) return <p>No results to rank yet</p>;
  return (
    <div className="space-y-5">
      <Fld label="Programme and semester" htmlFor="rk-g"><Select id="rk-g" value={on} onChange={(e) => setGroup(e.target.value)}>{groups.map((g) => { const [p, s] = g.split("|"); return <option key={g} value={g}>{p}{s ? `, semester ${s}` : ""}</option>; })}</Select></Fld>
      <table className="w-full text-left">
        <thead><tr><th className="w-16">Rank</th><th>Student</th><th className="text-right">SGPA</th></tr></thead>
        <tbody>{rows.filter((r) => key(r) === on).slice(0, 10).map((r, i) => <tr key={i}><td className="tabular-nums">{r.rank}</td><td>{r.student_name}<span className="block">{r.admission_no}</span></td><td className="text-right tabular-nums">{Number(r.sgpa).toFixed(2)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
