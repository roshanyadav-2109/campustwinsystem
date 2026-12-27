"use client";
// The staff side of a test: who took it, one student's answers with marking, how the class answered, and the live list of
// students. Lists stand full width; a student opens at the side.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { AnswerFileLink } from "@/components/proctor/proctor";
import { markShort, monitorTest, reviewAttempt, testEvents, testSummary, type MonitorRow, type QConfig, type Summary } from "@/app/dashboard/tests/actions";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, num, useAct } from "@/components/student/records";
import { Figures } from "@/components/lead/figures";
import { Btn, Columns, Empty, Input, Note } from "@/ui/parts";
import { Bar, SidePanel, Sign } from "@/ui/kit";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";

/** Seconds, minutes or the day since something was last seen. */
export const ago = (iso: string | null) => { if (!iso) return ""; const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? `${s} seconds ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const mins = (sec: number | null) => (sec == null ? "" : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`);
// a cell starting = + - @ would run as a formula in a spreadsheet
const cell = (v: unknown) => { let x = v == null ? "" : String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
export function sheet(name: string, head: string[], rows: unknown[][]) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + [head, ...rows].map((l) => l.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `${name.replace(/[^\w\- ]+/g, "").trim() || "test"}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

// ------------------------------------------------------------------ responses
export type ResultRow = { attempt_id: number; /** null on an anonymous survey */ student_id?: number | null; student_name: string; section: string | null; attempt_no: number; submitted_at: string | null; score: number | null; to_mark: number; total: number; leaves: number; pass_marks: number | null };
const passed = (r: ResultRow) => (r.pass_marks != null && r.submitted_at && !r.to_mark ? Number(r.score) >= Number(r.pass_marks) : null);

export function ResultsCsv({ title, rows }: { title: string; rows: ResultRow[] }) {
  return <Btn icon="download" disabled={!rows.length} onClick={() => sheet(title, ["Student", "Section", "Attempt", "Submitted", "Score", "Out of", "Result", "Written answers to mark", "Left the page"],
    rows.map((r) => [r.student_name, r.section ?? "", r.attempt_no, r.submitted_at ? new Date(r.submitted_at).toLocaleString("en-IN") : "in progress", r.score ?? "", r.total, passed(r) == null ? "" : passed(r) ? "Pass" : "Not passed", r.to_mark, r.leaves]))}>Download</Btn>;
}

/** Everyone who took the test; a student opens with the answers, and written answers are marked there. */
export function Responses({ rows, survey, startOpen = null }: { rows: ResultRow[]; survey: boolean; startOpen?: number | null }) {
  const [open, setOpen] = usePanelOpen<string>(startOpen ? String(startOpen) : null);
  const now = rows.find((r) => String(r.attempt_id) === open);
  // an anonymous survey names nobody, so there is nothing to open
  const hidden = (r: ResultRow) => r.student_name.startsWith("Response ") && !r.section;
  const sections = [...new Set(rows.map((r) => r.section).filter(Boolean))] as string[];
  const nobody = rows.every(hidden);
  return (
    <>
      <Records title="Responses" rows={rows} rowKey={(r) => String(r.attempt_id)} name={(r) => r.student_name} none="Nobody has taken it yet" page={40} open={open} onOpen={nobody ? undefined : setOpen}
        filters={[...(sections.length > 1 ? [{ key: "section", label: "Section", all: "Every section", options: sections.map((x) => ({ value: x, label: x })), test: (r: ResultRow, v: string) => r.section === v }] : []),
          ...(survey ? [] : [{ key: "show", label: "Show", all: "Everyone", options: [{ value: "mark", label: "To be marked" }, { value: "fail", label: "Not passed" }, { value: "left", label: "Left the page" }],
            test: (r: ResultRow, v: string) => (v === "mark" ? r.to_mark > 0 : v === "fail" ? passed(r) === false : r.leaves > 0) }])]}
        cols={[
          { head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name}>{r.student_name}{r.attempt_no > 1 ? `, attempt ${r.attempt_no}` : ""}</StudentName>, lead: true }, { head: "Section", cell: (r) => r.section, width: "16%" },
          { head: "Submitted", cell: (r) => (r.submitted_at ? stamp(r.submitted_at) : "Writing now"), width: "18%" }, { head: "Left the page", cell: (r) => r.leaves || "", align: "r", width: "13%" },
          ...(survey ? [] : [{ head: "Result", cell: (r: ResultRow) => (r.to_mark ? <State kind="act" word={`${r.to_mark} to mark`} /> : passed(r) == null ? "" : <State kind={passed(r) ? "ok" : "no"} word={passed(r) ? "Passed" : "Not passed"} />), align: "c" as const, width: "14%" },
            { head: "Score", cell: (r: ResultRow) => (r.submitted_at ? `${num(r.score ?? 0)}/${num(r.total)}` : ""), align: "r" as const, width: "12%" }]),
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student_name ?? ""}>
        {now && (!now.submitted_at ? <p>Still writing. The answers show once the test is submitted.</p> : hidden(now) ? <p>This survey is anonymous. Answers are shown together under Summary.</p> : <Answers key={now.attempt_id} attemptId={now.attempt_id} />)}
      </SidePanel>
    </>
  );
}

type Reviewed = NonNullable<Awaited<ReturnType<typeof reviewAttempt>>>;
type Q = NonNullable<Reviewed["questions"]>[number];
const said = (q: Q, v: unknown): string => {
  if (v == null) return "No answer";
  if (q.kind === "single" || q.kind === "dropdown") return q.options[Number(v)];
  if (q.kind === "multi") return (v as number[]).map((k) => q.options[k]).join(", ");
  if (q.kind === "grid" && Array.isArray(v)) return (v as (number | null)[]).map((c, r) => `${(q as { config?: QConfig }).config?.rows?.[r] ?? r + 1}: ${c == null ? "no answer" : q.options[c]}`).join("; ");
  if (q.kind === "truefalse") return v ? "True" : "False";
  if (q.kind === "number") return String((v as { value?: number }).value ?? v);
  return q.kind === "text" && Array.isArray(v) ? (v as string[]).join(" or ") : String(v);
};

export type PracticeRow = { student_id: number; student_name: string; section: string | null; tries: number; best: number | null; last: number | null; total: number | null; last_at: string | null };
/** 1142: a practice test: who tried, how often, the best and the last score. */
export function PracticeResults({ rows }: { rows: PracticeRow[] }) {
  const of = (v: number | null, total: number | null) => (v == null ? "" : `${num(v)}/${num(total ?? 0)}`);
  return (
    <>
      <Figures items={[{ title: "Students who tried", value: rows.length }, { title: "Tries", value: rows.reduce((n, r) => n + r.tries, 0) }]} />
      <Records title="Students" rows={rows} rowKey={(r) => String(r.student_id)} name={(r) => r.student_name} none="Nobody has tried it yet" page={60}
        cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Section", cell: (r) => r.section, width: "16%" }, { head: "Tries", cell: (r) => r.tries, align: "r", width: "10%" },
          { head: "Best", cell: (r) => of(r.best, r.total), align: "r", width: "12%" }, { head: "Last", cell: (r) => of(r.last, r.total), align: "r", width: "12%" }]} />
    </>
  );
}

/** One student's answers; written ones are given marks here. */
export function Answers({ attemptId }: { attemptId: number }) {
  const [r, setR] = useState<Reviewed | null | undefined>(undefined);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const { pending, run, problem, said: told, hush } = useAct();
  const load = () => void reviewAttempt(attemptId).then(setR, () => setR(null));
  useEffect(load, [attemptId]);
  if (r === undefined) return <p role="status">Opening the answers</p>;
  if (!r) return <Note ok={false}>The answers could not be opened. Refresh the page.</Note>;
  if (r.held) return <p>Submitted. The results are shown when they are released.</p>;
  const pass = r.pass_marks != null && r.score != null && !r.to_mark ? Number(r.score) >= Number(r.pass_marks) : null;
  return (
    <div className="space-y-6">
      <Facts facts={[["Score", <b key="s">{r.score != null ? num(r.score) : "Not marked yet"}{r.score != null && r.total != null ? ` of ${num(r.total)}` : ""}</b>], ["Result", pass == null ? null : <State key="r" kind={pass ? "ok" : "no"} word={pass ? "Passed" : "Not passed"} full />],
        ["Pass marks", num(r.pass_marks)], ["Still to be marked", r.to_mark ? `${r.to_mark} written` : null], ["Left the test page", r.leaves > 0 ? `${r.leaves} times` : null]]} />
      {!r.answers_shown && <p>The correct answers are not shown.</p>}
      {problem && <Note ok={false}>{problem}</Note>}
      <ol className="space-y-3">{r.questions?.map((q, i) => {
        const v = marks[q.id] ?? (q.got != null ? String(q.got) : ""), n = Number(marks[q.id]), wrong = !(marks[q.id] ?? "").trim() || !Number.isFinite(n) || n < 0 || n > Number(q.marks);
        return (
          <li key={q.id} className="rounded-[8px] bg-panel p-4">
            <div className="flex items-start justify-between gap-4"><h3 className="font-semibold">{i + 1}. {q.prompt}</h3><span className={`shrink-0 font-semibold tabular-nums ${q.got != null && Number(q.got) <= 0 ? "text-down" : ""}`}>{q.got == null ? "Not marked" : `${num(q.got)}/${num(q.marks)}`}</span></div>
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture the teacher added, from private files */}
            {q.image_url && <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="mt-3 max-h-48 rounded-[8px]" />}
            <p className="mt-2 whitespace-pre-wrap break-words">{q.kind === "file" ? (q.given && typeof q.given === "object" ? <AnswerFileLink attempt={attemptId} question={q.id} name={(q.given as { name?: string }).name} /> : "No file") : said(q, q.given)}</p>
            {!["short", "long", "file"].includes(q.kind) && q.answer != null && Number(q.got ?? 0) < Number(q.marks) && <p className="mt-2">Correct answer: <b>{said(q, q.answer)}</b></p>}
            {q.feedback && <p className="mt-2">{q.feedback}</p>}
            {["short", "long", "file"].includes(q.kind) && <div className="mt-3 flex items-center gap-2"><Input className="w-24!" inputMode="decimal" aria-label={`Marks for question ${i + 1}, of ${num(q.marks)}`} value={v} onChange={(e) => setMarks({ ...marks, [q.id]: e.target.value })} /><span>/{num(q.marks)}</span>
              <Btn size={28} disabled={pending || wrong} onClick={() => run(() => markShort(attemptId, q.id, n), load, "Marks saved.")}>Save marks</Btn></div>}
          </li>
        );
      })}</ol>
      <Notice said={told} onClose={hush} />
    </div>
  );
}

// ------------------------------------------------------------------ summary
type SumQ = Summary["questions"][number];
/** The choices of one question with how many took each; the correct one carries the green sign. */
function Taken({ q }: { q: SumQ }) {
  const line = (key: React.Key, label: string, n: number, right: boolean) => (
    <li key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_84px] items-center gap-3">
      <span className="flex min-w-0 items-center gap-2">{right && <Sign kind="ok" size={18} label="Correct" />}<span className={right ? "font-semibold" : ""}>{label}</span></span>
      <Bar pct={q.seen ? (100 * n) / q.seen : 0} label={`${label}: ${n} of ${q.seen}`} /><span className="text-right tabular-nums">{n} ({q.seen ? Math.round((100 * n) / q.seen) : 0}%)</span>
    </li>
  );
  if (!q.choices) return null;
  if (q.kind === "grid") return (
    <div className="overflow-x-auto"><table className="kc-table w-full"><thead><tr><th><span className="sr-only">Row</span></th>{q.options.map((o, c) => <th key={c} className="text-center">{o}</th>)}</tr></thead>
      <tbody>{(q.choices as number[][]).map((row, r) => <tr key={r}><th scope="row" className="font-normal">{q.config?.rows?.[r]}</th>{row.map((n, c) => <td key={c} className={`text-center tabular-nums ${Array.isArray(q.answer) && (q.answer as number[])[r] === c ? "font-semibold text-up" : ""}`}>{n}</td>)}</tr>)}</tbody></table></div>
  );
  const at = (k: number) => Number(q.choices![k] ?? 0);
  return (
    <ul className="space-y-2">
      {["single", "multi", "dropdown"].includes(q.kind) && q.options.map((o, k) => line(k, o, at(k), q.kind === "multi" ? ((q.answer as number[]) ?? []).includes(k) : Number(q.answer) === k))}
      {q.kind === "scale" && q.choices.map((_, k) => { const v = (q.config?.min ?? 1) + k; return line(k, `${v}${k === 0 && q.config?.low ? ` (${q.config.low})` : ""}${v === q.config?.max && q.config?.high ? ` (${q.config.high})` : ""}`, at(k), q.answer === v); })}
      {q.kind === "truefalse" && ["True", "False"].map((o, k) => line(k, o, at(k), (q.answer === true) === (k === 0)))}
    </ul>
  );
}

export function TestSummary({ testId, survey = false }: { testId: number; survey?: boolean }) {
  const [s, setS] = useState<Summary | null | undefined>(undefined);
  useEffect(() => { void testSummary(testId).then(setS); }, [testId]);
  if (s === undefined) return <p role="status">Opening the summary</p>;
  if (!s || !s.responses) return <Empty icon="chart-bar" title="Nobody has answered yet" />;
  if ((s as Summary & { hidden?: boolean }).hidden) return <p>{s.responses} so far. The summary shows from 5 responses.</p>;
  const top = Math.max(...s.scores.map(([, t]) => Number(t) || 0), 1);
  const bands = Array.from({ length: 10 }, (_, b) => s.scores.filter(([sc]) => Math.min(9, Math.floor((Number(sc) / top) * 10)) === b).length);
  return (
    <>
      <Figures items={[
        { title: "Responses", value: s.responses }, !survey && s.average != null && { title: "Average", value: num(s.average), word: `/${num(top)}`, graph: <Bar pct={(Number(s.average) / top) * 100} label={`Average ${num(s.average)} of ${num(top)}`} /> },
        !survey && s.highest != null && { title: "Highest and lowest", value: `${num(s.highest)} and ${num(s.lowest)}` },
        !survey && s.pass_marks != null && { title: "Passed", value: s.passed ?? 0, word: `/${s.responses}`, bad: (s.passed ?? 0) < s.responses / 2 },
      ]} />
      {!survey && <section className="mb-8 rounded-[8px] bg-panel p-5"><h2 className="mb-3 text-[16px] font-semibold">How the scores are spread</h2>
        <Columns label="Students in each tenth of the marks" height={150} items={bands.map((n, b) => ({ key: String(b), label: `${b * 10}%`, value: n }))} /></section>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {s.questions.map((q, i) => (
          <section key={q.id} className="rounded-[8px] bg-panel p-5">
            <h2 className="font-semibold">{i + 1}. {q.prompt}</h2>
            {q.choices && q.kind !== "grid" ? (
              <div className="mt-3">
                <FigBlocks>
                  {survey || Number(q.marks) === 0 ? <FigBlock label="Answered" value={q.answered}><small>/{q.seen}</small></FigBlock> : <FigBlock label="Got full marks" value={q.full}><small>/{q.seen}</small></FigBlock>}
                </FigBlocks>
              </div>
            ) : <p className="mb-4 mt-1">{survey || Number(q.marks) === 0 ? `${q.answered}/${q.seen} answered` : q.kind === "short" ? `${q.answered}/${q.seen} answered. Average ${q.average ?? "not known"}/${num(q.marks)}` : `${q.full}/${q.seen} got full marks`}</p>}
            <Taken q={q} />
            {!!q.common?.length && <><h3 className="mb-2 mt-4 font-semibold">Most common answers</h3><ul className="space-y-1">{q.common.map(([a, n]) => <li key={a} className="flex justify-between gap-4"><span className="min-w-0 break-words">{a}</span><span className="tabular-nums">{n}</span></li>)}</ul></>}
          </section>
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ watching
const EVENT: Record<string, string> = { start: "Started", resume: "Opened again", leave: "Left the test page", return: "Came back to the page", outside: "Went outside the exam area", inside: "Back inside the exam area",
  auto_submit: "Submitted automatically", submit: "Submitted", location_off: "Location stopped" };
const device = (ua: string | null) => !ua ? "" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android phone" : /Windows/.test(ua) ? "Windows computer" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux computer" : "Other device";
type Mon = MonitorRow & { loc_off?: boolean; loc_at?: string | null };

function Now({ r }: { r: Mon }) {
  if (r.status === "not_started") return <State kind="word" word="Not started" />;
  if (r.status === "submitted") return r.auto_reason ? <State kind="word" word={r.auto_reason === "time" ? "Time was up" : "Left too often"} /> : <State kind="ok" word="Submitted" />;
  return r.online ? <State kind="word" word={r.on_page ? "Writing" : "Page in the background"} /> : <State kind="act" word={`Not seen, ${ago(r.last_seen)}`} />;
}
const place = (r: Mon) => (!r.attempt_id ? "" : r.loc_off && r.status === "in_progress" ? <State kind="act" word="Not shared" /> : r.inside == null && r.start_inside == null ? "Not shared"
  : r.inside === false ? <State kind="act" word={`Outside${r.dist != null ? `, ${r.dist} m` : ""}`} /> : (r.outside_count ?? 0) > 0 ? `Inside, went out ${r.outside_count} times` : <State kind="ok" word="Inside" />);

/** Live for the subject's teachers and the invigilators (every 15 seconds); one record per student for the examinations department. */
export function TestMonitor({ testId, title, live, locationMode, survey = false }: { testId: number; title: string; live: boolean; locationMode: string; survey?: boolean }) {
  const [rows, setRows] = useState<Mon[] | null>(null);
  const [open, setOpen] = usePanelOpen<string>(null);
  const [log, setLog] = useState<Record<number, { at: string; kind: string; data: Record<string, unknown> }[]>>({});
  const [, tick] = useState(0);
  useEffect(() => {
    let stop = false;
    const load = () => void monitorTest(testId).then((r) => { if (!stop) setRows((r ?? []) as Mon[]); });
    load();
    if (!live) return () => { stop = true; };
    const h = setInterval(() => { if (document.visibilityState === "visible") load(); tick((n) => n + 1); }, 15000);
    return () => { stop = true; clearInterval(h); };
  }, [testId, live]);
  const now = rows?.find((r) => String(r.student_id) === open), attempt = now?.attempt_id ?? null;
  useEffect(() => { if (attempt) void testEvents(attempt).then((e) => setLog((m) => ({ ...m, [attempt]: e }))); }, [attempt]);
  if (!rows) return <p role="status">Opening the list</p>;
  const loc = locationMode !== "off";
  const groups: [string, string, (r: Mon) => boolean][] = [["not_started", "Not started", (r) => r.status === "not_started"], ["in_progress", "Writing now", (r) => r.status === "in_progress"], ["submitted", "Submitted", (r) => r.status === "submitted"],
    ["offline", "Not seen for a while", (r) => r.status === "in_progress" && !r.online], ["left", "Left the page", (r) => (r.leaves ?? 0) > 0],
    ...(loc ? [["outside", "Outside the area", (r) => r.inside === false || (r.outside_count ?? 0) > 0 || r.start_inside === false] as [string, string, (r: Mon) => boolean]] : [])];
  const count = (k: string) => rows.filter(groups.find((g) => g[0] === k)![2]).length;
  const csv = () => sheet(`${title} - students`, ["Student", "Roll", "Section", "Status", "Started", "Submitted", "Time taken (min)", "Answered", "Questions", "Left the page", "Times outside the area", "Started inside the area", "Distance outside (m)", "Network address", "Device", "Score", "Out of", "Submitted automatically"],
    rows.map((r) => [r.student_name, r.roll_no, r.section, r.status.replace("_", " "), r.started_at ? new Date(r.started_at).toLocaleString("en-IN") : "", r.submitted_at ? new Date(r.submitted_at).toLocaleString("en-IN") : "",
      r.seconds_used != null ? (r.seconds_used / 60).toFixed(1) : "", r.answered, r.questions, r.leaves, r.outside_count, r.start_inside == null ? "" : r.start_inside ? "yes" : "no", r.start_dist, r.ip, device(r.device), r.score, r.total,
      r.auto_reason === "time" ? "time up" : r.auto_reason === "leaves" ? "left the page too often" : ""]));
  return (
    <>
      <Figures items={[{ title: "Submitted", value: count("submitted"), word: `/${rows.length}` }, live && { title: "Writing now", value: count("in_progress") }, { title: "Not started", value: count("not_started") }, { title: "Left the page", value: count("left"), bad: count("left") > 0 }]} />
      <Records art="no-students" title="Students" rows={rows} rowKey={(r) => String(r.student_id)} name={(r) => r.student_name} none="No students in this test" page={60} open={open} onOpen={setOpen} right={<Btn icon="download" disabled={!rows.length} onClick={csv}>Download</Btn>}
        filters={[{ key: "show", label: "Show", all: `Everyone (${rows.length})`, options: groups.map(([k, l]) => ({ value: k, label: `${l} (${count(k)})` })), test: (r, v) => groups.find((g) => g[0] === v)![2](r) }]}
        cols={[
          { head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Roll", cell: (r) => r.roll_no, align: "r", width: "7%" }, { head: "Status", cell: (r) => <Now r={r} />, width: "19%" },
          { head: "Answered", cell: (r) => (r.attempt_id ? `${r.answered ?? 0}/${r.questions ?? 0}` : ""), align: "r", width: "11%" }, { head: "Time taken", cell: (r) => mins(r.seconds_used), align: "r", width: "11%" },
          { head: "Left the page", cell: (r) => (r.leaves ? <span className="text-down">{r.leaves}</span> : ""), align: "r", width: "12%" }, ...(loc ? [{ head: "Location", cell: place, width: "17%" }] : []),
          ...(survey ? [] : [{ head: "Score", cell: (r: Mon) => (r.status === "submitted" && r.score != null ? `${num(r.score)}/${num(r.total)}` : ""), align: "r" as const, width: "11%" }]),
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student_name ?? ""}>
        {now && <div className="space-y-6">
          <Facts facts={[["Section", now.section], ["Attempt", now.attempts > 1 ? now.attempt_no : null], ["Started", stamp(now.started_at)], ["On question", live && now.status === "in_progress" && now.viewing ? `${now.viewing}/${now.questions}` : null], ["Device", device(now.device)],
            ["Network address", now.ip], ["Location", loc && now.attempt_id ? place(now) : null], ["Location accurate to", now.accuracy != null ? `about ${now.accuracy} m` : null],
            ["Map", now.lat != null && now.lng != null ? <a key="m" className="font-semibold underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${now.lat}&mlon=${now.lng}#map=17/${now.lat}/${now.lng}`}>Open the map</a> : null]]} />
          {now.attempt_id ? (
            <ol className="space-y-2">{(log[now.attempt_id] ?? []).map((e, k) => <li key={k} className="flex gap-4"><time className="w-24 shrink-0 tabular-nums">{clock(e.at)}</time>
              <span>{EVENT[e.kind] ?? e.kind}{e.data?.dist != null && e.kind === "outside" ? `, ${String(e.data.dist)} m outside${e.data.zone ? ` ${String(e.data.zone)}` : ""}` : ""}{e.data?.count != null ? ` (${String(e.data.count)} times)` : ""}{e.kind === "start" && e.data?.inside === false ? " outside the area" : ""}</span></li>)}</ol>
          ) : <p>Has not opened the test.</p>}
        </div>}
      </SidePanel>
    </>
  );
}
