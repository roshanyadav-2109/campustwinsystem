"use client";
// Course feedback for the staff: the windows as one table, and one window as its teachers with what each was given. A teacher opens
// at the side with every question and the comments. The IQAC or the academic office also opens, closes and times the windows.
import { useEffect, useState } from "react";
import { Figures } from "@/components/lead/figures";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { BarList, Btn, BtnRow, Filter, FilterBar, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Bar, Checkbox, Choices, ConfirmDialog, SidePanel } from "@/ui/kit";
import { CFB_KIND, fmtWhen, pct, type CfbReport, type CfbRow, type CfbWindow, type CfbWindows } from "@/lib/course-feedback-shared";
import { loadComments, saveSettings, saveWindow, windowAction } from "@/app/dashboard/course-feedback/actions";
import { StaffName } from "@/ui/student-name";

const BASE = "/dashboard/course-feedback";
// <input type="datetime-local"> wants local "YYYY-MM-DDTHH:mm"
const local = (iso?: string) => {
  const d = iso ? new Date(iso) : new Date(), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const plus = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const word = (w: CfbWindow) => (w.closed ? "Closed" : w.status === "open" ? "Open" : "Draft");
const nameOf = (w: CfbWindow) => `${CFB_KIND[w.kind]}, ${w.semester}`;
type Act = ReturnType<typeof useAct>;

// ---------------------------------------------------------------- all windows
export function FeedbackHome({ data }: { data: CfbWindows }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const act = useAct(), now = data.windows.find((w) => String(w.id) === open) ?? null;
  const show = (k: string | null) => { act.setProblem(null); setOpen(k); };
  return (
    <div>
      <PageHead title="Course feedback">{data.canRun && <><Btn icon="settings" href={`${BASE}/settings`}>Questions and rules</Btn><Btn kind="primary" icon="new" onClick={() => show("new")}>New window</Btn></>}</PageHead>
      <Records title="Feedback windows" rows={data.windows} rowKey={(w) => String(w.id)} name={nameOf} none={data.canRun ? "No feedback window yet" : "No feedback to show yet"} open={open} onOpen={show}
        cols={[{ head: "Window", cell: (w) => CFB_KIND[w.kind], lead: true }, { head: "Semester", cell: (w) => w.semester, width: "20%" }, { head: "Opens", cell: (w) => fmtWhen(w.opensAt), width: "16%" }, { head: "Closes", cell: (w) => fmtWhen(w.closesAt), width: "16%" },
          { head: "Answered", cell: (w) => <><span className="tabular-nums">{w.done}/{w.due}</span><Bar pct={pct(w.done, w.due)} label={`${pct(w.done, w.due)}% answered`} /></>, width: "18%" }, { head: "Status", cell: word, width: "10%" }]} />
      <SidePanel open={open === "new" || !!now} onClose={() => show(null)} title={now ? nameOf(now) : "New window"} foot={now && <Btn kind="primary" href={`${BASE}?w=${now.id}`}>{now.closed ? "See the results" : "See who has answered"}</Btn>}>
        {now ? <div className="space-y-6"><Facts facts={[["Status", word(now)], ["Opens", fmtWhen(now.opensAt)], ["Closes", fmtWhen(now.closesAt)], ["Ratings given", `${now.done}/${now.due}`], ["Students finished", `${now.studentsDone}/${now.students}`]]} />
          {data.canRun && !now.closed && <Manage key={now.id} w={now} data={data} act={act} gone={() => show(null)} />}</div>
          : open === "new" && <WindowForm data={data} act={act} done={() => show(null)} />}
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// Open, refresh, remind, close or delete one window, and change its times.
function Manage({ w, data, act, gone }: { w: CfbWindow; data: CfbWindows; act: Act; gone: () => void }) {
  const [ask, setAsk] = useState<"close" | "delete" | null>(null);
  const { pending, run, problem, setProblem } = act, live = w.status === "open" && !w.closed;
  const go = (what: "open" | "refresh" | "close" | "delete" | "remind", after?: () => void) => run(() => windowAction(w.id, what), after);
  return (
    <>
      <BtnRow align="start">
        {w.status === "draft" && <Btn kind="primary" disabled={pending} onClick={() => go("open")}>Open it to students</Btn>}
        {live && <Btn disabled={pending} onClick={() => go("remind")}>Remind students</Btn>}
        {live && <Btn disabled={pending} onClick={() => go("refresh")}>Add late registrations</Btn>}
        {w.status !== "draft" && w.status !== "closed" && <Btn disabled={pending} onClick={() => { setProblem(null); setAsk("close"); }}>Close now</Btn>}
        {w.status === "draft" && <Btn kind="danger" disabled={pending} onClick={() => { setProblem(null); setAsk("delete"); }}>Delete</Btn>}
      </BtnRow>
      {problem && !ask && <Note ok={false}>{problem}</Note>}
      {w.status !== "closed" && <WindowForm data={data} edit={w} act={act} />}
      <ConfirmDialog open={!!ask} onClose={() => setAsk(null)} title={ask === "delete" ? "Delete this draft window?" : "Close the feedback now?"} confirm={ask === "delete" ? "Delete" : "Close now"} busy={pending} error={problem}
        onConfirm={() => ask && go(ask, () => { setAsk(null); if (ask === "delete") gone(); })}>{ask === "close" && <p>Students can no longer answer, and results show.</p>}</ConfirmDialog>
    </>
  );
}

function WindowForm({ data, edit, act, done }: { data: CfbWindows; edit?: CfbWindow; act: Act; done?: () => void }) {
  const [sem, setSem] = useState(String(edit?.semesterId ?? data.semesters.find((s) => s.current)?.id ?? data.semesters[0]?.id ?? ""));
  const [kind, setKind] = useState<string>(edit?.kind ?? "mid");
  const [from, setFrom] = useState(local(edit?.opensAt)), [to, setTo] = useState(local(edit?.closesAt ?? plus(7)));
  if (!edit && !data.semesters.length) return <p>Add the semesters first, in Settings under Programmes.</p>;
  const locked = edit?.status === "open" && new Date(edit.opensAt) <= new Date();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); act.run(async () => {
      const a = new Date(from), b = new Date(to);
      if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return { ok: false as const, error: "Enter when it opens and when it closes." };
      return saveWindow({ id: edit?.id, semesterId: Number(sem), kind, opensAt: a.toISOString(), closesAt: b.toISOString() });
    }, done, "Saved."); }}>
      {!edit && <>
        <Fld label="Semester" htmlFor="cf-s"><Select id="cf-s" required value={sem} onChange={(e) => setSem(e.target.value)}>{data.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
        <Fld label="Which feedback"><Choices label="Which feedback" value={kind} onChange={([k]) => setKind(k)} options={[{ value: "mid", label: CFB_KIND.mid }, { value: "end", label: CFB_KIND.end }]} /></Fld>
      </>}
      <Fld label="Opens" htmlFor="cf-f"><Input id="cf-f" type="datetime-local" required disabled={locked} value={from} onChange={(e) => setFrom(e.target.value)} /></Fld>
      <Fld label="Closes" htmlFor="cf-t"><Input id="cf-t" type="datetime-local" required value={to} onChange={(e) => setTo(e.target.value)} /></Fld>
      {!edit && act.problem && <Note ok={false}>{act.problem}</Note>}
      <Btn type="submit" kind={edit ? "secondary" : "primary"} disabled={act.pending}>{act.pending ? "Saving" : edit ? "Save the times" : "Make the window"}</Btn>
    </form>
  );
}

// ---------------------------------------------------------------- one window
export function FeedbackWindow({ w, data, report }: { w: CfbWindow; data: CfbWindows; report: CfbReport }) {
  const [view, setView] = useState("teachers"), [ask, setAsk] = useState("");
  const [open, setOpen] = usePanelOpen<string>(null);
  const act = useAct(), key = (r: CfbRow) => `${r.courseId}:${r.staffId}`, now = report.rows.find((r) => key(r) === open) ?? null;
  const manage = data.canRun && !w.closed, scored = report.closed && report.rows.some((r) => r.shown);
  const score = (r: CfbRow) => (!r.shown ? (report.closed ? `Under ${report.minResponses} answers` : "After closing") : (ask ? r.byQuestion?.[ask] : r.average)?.toFixed(2) ?? "");
  const views = report.sections.length > 0 && <Filter label="Show" value={view} changed={view !== "teachers"} onChange={setView} options={[{ value: "teachers", label: "Teachers" }, { value: "sections", label: "Sections" }]} />;
  const byQ = scored && view === "teachers" && <Filter label="Score for" value={ask} changed={!!ask} onChange={setAsk} options={[{ value: "", label: "All questions" }, ...report.questions.map((q) => ({ value: q.k, label: q.prompt }))]} />;
  return (
    <div>
      <PageHead title={`${CFB_KIND[w.kind]} feedback, ${w.semester}`} back={{ href: BASE, label: "Course feedback" }}>
        {report.canAll && w.status !== "draft" && <Btn icon="download" href={`${BASE}/csv?w=${w.id}`}>Download for NAAC</Btn>}
        {manage && <Btn kind="primary" onClick={() => { act.setProblem(null); setOpen("manage"); }}>{w.status === "draft" ? "Open or change it" : "Remind or close"}</Btn>}
      </PageHead>
      <Figures items={[{ title: "Ratings given", value: `${w.done}/${w.due}`, graph: <Bar pct={pct(w.done, w.due)} label={`${pct(w.done, w.due)}%`} /> }, { title: "Response rate", value: `${pct(w.done, w.due)}%` },
        { title: "Students finished", value: `${w.studentsDone}/${w.students}` }, { title: w.closed ? "Closed" : w.status === "draft" ? "Draft, closes" : "Closes", value: fmtWhen(w.closesAt) }]} />
      <div className="mt-6">
        {(views || byQ) && <FilterBar>{views}{byQ}</FilterBar>}
        {view === "sections" ? (
          <Records art="no-students" title="By section" rows={report.sections} rowKey={(s) => s.section} name={(s) => s.section} none="No sections" page={50}
            cols={[{ head: "Section", cell: (s) => s.section, lead: true }, { head: "Students", cell: (s) => s.students, align: "r", width: "16%" }, { head: "Finished", cell: (s) => s.finished, align: "r", width: "16%" }, { head: "Rate", cell: (s) => <><span className="tabular-nums">{pct(s.finished, s.students)}%</span><Bar pct={pct(s.finished, s.students)} label={`${pct(s.finished, s.students)}% finished`} /></>, width: "26%" }]} />
        ) : (
          <Records title="Teachers" rows={report.rows} rowKey={key} name={(r) => r.teacher} none="Nobody to show yet" page={30} open={open} onOpen={setOpen}
            filters={[...new Set(report.rows.map((r) => r.department ?? ""))].filter(Boolean).length > 1 ? [{ key: "dep", label: "Department", all: "All", options: [...new Set(report.rows.map((r) => r.department ?? ""))].filter(Boolean).sort().map((d) => ({ value: d, label: d })), test: (r, v) => r.department === v }] : []}
            cols={[{ head: "Teacher", cell: (r) => <StaffName id={r.staffId} name={r.teacher}>{r.mine ? `${r.teacher} (you)` : r.teacher}</StaffName>, lead: true }, { head: "Course", cell: (r) => `${r.code} ${r.course}`, width: "26%" }, { head: "Department", cell: (r) => r.department ?? "", width: "17%" },
              { head: "Answered", cell: (r) => <><span className="tabular-nums">{r.done}/{r.due}</span><Bar pct={pct(r.done, r.due)} label={`${pct(r.done, r.due)}% answered`} /></>, width: "15%" }, { head: "Score /5", cell: score, align: "r", width: "13%" }, { head: "Comments", cell: (r) => (r.shown ? r.commentCount ?? 0 : ""), align: "r", width: "10%" }]} />
        )}
        {!report.closed && <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Scores and comments show after the window closes, for teachers with at least {report.minResponses} answers.</p>}
      </div>
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.teacher ?? ""}>
        {now && <div className="space-y-6"><Facts facts={[["Teacher", <StaffName key="t" id={now.staffId} name={now.teacher} />], ["Course", `${now.code} ${now.course}`], ["Department", now.department], ["Answered", `${now.done}/${now.due}`], ["Average of 5", now.shown ? now.average?.toFixed(2) : score(now)]]} />
          {now.shown && now.byQuestion && <section className="space-y-3"><h3 className="text-[16px] font-semibold">Each question</h3><BarList label="Average of each question" max={5} format={(n) => n.toFixed(2)} items={report.questions.filter((q) => now.byQuestion![q.k] != null).map((q) => ({ key: q.k, label: q.prompt, value: now.byQuestion![q.k] }))} /></section>}
          {now.shown && (now.commentCount ?? 0) > 0 && <Comments key={key(now)} windowId={report.id} courseId={now.courseId} staffId={now.staffId} />}</div>}
      </SidePanel>
      <SidePanel open={open === "manage" && manage} onClose={() => setOpen(null)} title="This window">
        <div className="space-y-6"><Facts facts={[["Status", w.status === "open" ? <State key="s" kind="ok" word="Open" /> : word(w)], ["Opens", fmtWhen(w.opensAt)], ["Closes", fmtWhen(w.closesAt)]]} /><Manage w={w} data={data} act={act} gone={() => setOpen(null)} /></div>
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// The comments for one teacher, read when they are opened (only after closing and over the minimum; the database checks).
function Comments({ windowId, courseId, staffId }: { windowId: number; courseId: number; staffId: number }) {
  const [got, setGot] = useState<{ list?: string[]; error?: string } | null>(null);
  useEffect(() => { let on = true; void loadComments(windowId, courseId, staffId).then((r) => { if (on) setGot(r.ok ? { list: r.comments } : { error: r.error }); }); return () => { on = false; }; }, [windowId, courseId, staffId]);
  return (
    <section className="space-y-3"><h3 className="text-[16px] font-semibold">Comments</h3>
      {!got ? <p role="status">Loading the comments</p> : got.error ? <Note ok={false}>{got.error}</Note> : <ul className="space-y-2">{got.list?.map((c, i) => <li key={i} className="whitespace-pre-wrap rounded-[8px] bg-panel px-4 py-3">{c}</li>)}</ul>}
    </section>
  );
}

// ---------------------------------------------------------------- the questions and rules, per institution
export function SettingsForm({ min, hallTicket, questions, isDefault }: { min: number; hallTicket: boolean; questions: string[]; isDefault: boolean }) {
  const [m, setM] = useState(String(min)), [ht, setHt] = useState(hallTicket), [q, setQ] = useState(questions.join("\n"));
  const { pending, run, problem, said, hush } = useAct();
  return (
    <form noValidate className="space-y-6 rounded-[8px] bg-panel p-5" onSubmit={(e) => { e.preventDefault(); run(() => saveSettings({ min: Number(m), hallTicket: ht, questions: q.split(/\r?\n/) }), undefined, "Saved."); }}>
      <Fld label="Questions, each rated 1 to 5" htmlFor="cf-q" hint={isDefault ? "One on each line. This is the standard set, in the UGC and NAAC style" : "One on each line. Clear the box to go back to the standard set"}><Textarea id="cf-q" rows={10} value={q} onChange={(e) => setQ(e.target.value)} /></Fld>
      <Fld label="Fewest answers before a teacher's result shows" htmlFor="cf-m" hint="3 to 50, so no student can be guessed"><Input id="cf-m" className="max-w-[120px]" type="number" required min={3} max={50} value={m} onChange={(e) => setM(e.target.value)} /></Fld>
      <Checkbox label="Feedback before the hall ticket" help="Students give the end-semester feedback before they can download it" checked={ht} onChange={(e) => setHt(e.target.checked)} />
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Btn>
      <Notice said={said} onClose={hush} />
    </form>
  );
}
