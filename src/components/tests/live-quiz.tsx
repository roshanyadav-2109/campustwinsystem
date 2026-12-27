"use client";
// A live quiz in class (1136): the teacher shows one question at a time on the classroom screen, students answer on their phones.
// The live signal says "something changed" and the screen re-reads; without the live service it asks every few seconds.
import { StudentName } from "@/ui/student-name";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { bankList, type BankQ } from "@/app/dashboard/tests/proctor-actions";
import { answerQuiz, hostView, liveNow, makeQuiz, moveQuiz, removeQuiz } from "@/app/dashboard/tests/live-actions";
import type { HostView, LiveQuestion, LiveView, QuizRow } from "@/components/tests/live-types";
import { Facts, PanelButton, Records, type RecordRow } from "@/components/student/record-list";
import { useLive } from "@/lib/live";
import { Btn, Empty, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Checkbox, Sign } from "@/ui/kit";
import { day } from "@/components/student/records";

type Pair = { section_id: number; subject_id: number; label: string; subject: string };
const LIVE_KINDS = ["single", "multi", "dropdown", "truefalse"];
const WORD: Record<QuizRow["state"], string> = { ready: "Ready", open: "Running", shown: "Running", ended: "Over" };

/** Seconds left, counted on this device from what the server said. */
function useLeft(left: number | null | undefined, key: string) {
  const [s, setS] = useState(left ?? 0);
  useEffect(() => {
    const end = Date.now() + (left ?? 0) * 1000;
    const tick = () => setS(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    const first = setTimeout(tick, 0), t = setInterval(tick, 500);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [left, key]);
  return s;
}

export function LiveQuizzes({ rows, pairs }: { rows: QuizRow[]; pairs: Pair[] }) {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <PageHead title="Live quiz" back={{ href: "/dashboard/tests", label: "Tests" }}>
        {pairs.length > 0 && <PanelButton icon="new" label="New live quiz"><QuizForm pairs={pairs} /></PanelButton>}
      </PageHead>
      {problem && <Note ok={false}>{problem}</Note>}
      <Records art="no-exams" label="Live quizzes" none="No live quiz yet"
        columns={[{ label: "Quiz" }, { label: "Subject", width: "18%", wide: true }, { label: "Class", width: "16%" }, { label: "Date", width: "13%" }, { label: "Questions", width: "10%", align: "right" }, { label: "Students", width: "10%", align: "right" }, { label: "Right answers", width: "12%", align: "right" }, { label: "Status", width: "10%" }]}
        rows={rows.map((q): RecordRow => ({
          id: q.id, name: q.title, cells: [q.title, q.subject, q.classes, day(q.on_day), q.questions, q.joined || "", q.score == null ? "" : `${q.score}%`, WORD[q.state]],
          body: <Facts facts={[["Subject", q.subject], ["Class", q.classes], ["Questions", q.questions], ["Students", q.joined || null], ["Right answers", q.score == null ? null : `${q.score}%`]]} />,
          foot: <div className="flex flex-wrap gap-2">
            <Btn kind="primary" href={`?live=${q.id}`}>{q.state === "ready" ? "Start in class" : q.state === "ended" ? "See the result" : "Continue"}</Btn>
            {(q.state === "ready" || q.state === "ended") && <Btn kind="danger" disabled={pending} onClick={() => start(async () => { const r = await removeQuiz(q.id); if (r.ok) router.refresh(); else setProblem(r.error); })}>Remove</Btn>}
          </div>,
        }))} />
    </div>
  );
}

function QuizForm({ pairs }: { pairs: Pair[] }) {
  const router = useRouter();
  const subjects = [...new Map(pairs.map((p) => [p.subject_id, p.subject])).entries()];
  const [sub, setSub] = useState(subjects[0]?.[0] ?? 0);
  const classes = pairs.filter((p) => p.subject_id === sub);
  const [secs, setSecs] = useState<number[]>(classes.length === 1 ? [classes[0].section_id] : []);
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("30");
  const [bank, setBank] = useState<BankQ[] | null | undefined>(undefined);
  const [sel, setSel] = useState<number[]>([]);
  const [find, setFind] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { let on = true; bankList(sub).then((r) => { if (on) setBank(r); }); return () => { on = false; }; }, [sub]);
  const usable = (bank ?? []).filter((q) => LIVE_KINDS.includes(q.kind)), shown = usable.filter((q) => q.prompt.toLowerCase().includes(find.trim().toLowerCase()));
  const pick = (id: number) => { const c = pairs.filter((p) => p.subject_id === id); setSub(id); setSecs(c.length === 1 ? [c[0].section_id] : []); setSel([]); setBank(undefined); };
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); setProblem(null); start(async () => {
      const r = await makeQuiz({ subjectId: sub, sections: secs, title, seconds: Number(time), questions: sel });
      if (r.ok) router.push(`?live=${r.id}`); else setProblem(r.error);
    }); }}>
      <Fld label="Name" htmlFor="lq-title"><Input required id="lq-title" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      <Fld label="Subject" htmlFor="lq-sub"><Select id="lq-sub" value={sub} onChange={(e) => pick(Number(e.target.value))}>{subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></Fld>
      {classes.length > 1 && <fieldset><legend className="mb-1 font-semibold">Class</legend><div className="grid grid-cols-4 gap-x-3">{classes.map((c) => <Checkbox key={c.section_id} label={c.label} checked={secs.includes(c.section_id)} onChange={(e) => setSecs(e.target.checked ? [...secs, c.section_id] : secs.filter((x) => x !== c.section_id))} />)}</div></fieldset>}
      <Fld label="Time for each question" htmlFor="lq-time"><Select id="lq-time" value={time} onChange={(e) => setTime(e.target.value)}>{[15, 20, 30, 45, 60, 90, 120].map((s) => <option key={s} value={s}>{s} seconds</option>)}</Select></Fld>
      <section>
        <h3 className="mb-2 font-semibold">Questions{sel.length ? `: ${sel.length} chosen` : ""}</h3>
        {bank === undefined ? <p role="status">Opening the question bank</p> : bank === null ? <Note ok={false}>The question bank could not be opened. Close this and try again.</Note>
          : !usable.length ? <div className="space-y-3"><p>This subject&apos;s question bank has no questions with choices.</p><Btn href="?bank=1">Add questions</Btn></div> : (
            <>
              {usable.length > 8 && <Input type="search" className="mb-2" aria-label="Find a question" placeholder="Find a question" value={find} onChange={(e) => setFind(e.target.value)} />}
              <div className="flex max-h-[42vh] flex-col overflow-y-auto">{shown.map((q) => <Checkbox key={q.id} label={q.prompt} checked={sel.includes(q.id)} onChange={(e) => setSel(e.target.checked ? [...sel, q.id] : sel.filter((x) => x !== q.id))} />)}</div>
            </>
          )}
      </section>
      {problem && <Note ok={false}>{problem}</Note>}
      <div><Btn type="submit" kind="primary" disabled={pending || !sel.length || !title.trim() || !secs.length}>{pending ? "Making it" : "Make the quiz"}</Btn></div>
    </form>
  );
}

/** One question, large enough for the classroom screen. After the answer is shown: how many chose each. */
function Question({ q, chose, picked, onPick }: { q: LiveQuestion; chose?: number[] | null; picked?: number[]; onPick?: (i: number) => void }) {
  const most = Math.max(1, ...(chose ?? []));
  return (
    <div>
      <h2 className="whitespace-pre-line text-[22px] font-semibold leading-snug sm:text-[28px]">{q.prompt}</h2>
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture the teacher added, from private files */}
      {q.image && <img src={q.image} alt="Picture for this question" className="mt-4 max-h-64 rounded-lg" />}
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {q.options.map((o, i) => {
          const right = q.answer?.includes(i), mine = picked?.includes(i);
          const look = `relative flex min-h-14 w-full items-center gap-3 overflow-hidden rounded-[8px] px-4 py-3 text-left text-[17px] ${right ? "bg-[#dff5e6] font-semibold" : mine ? `${q.answer ? "bg-[#fde3e3]" : "bg-[#dbeafe]"} font-semibold` : "bg-panel"}`;
          const inside = <>
            {chose && <span aria-hidden className={`absolute inset-y-0 left-0 ${right ? "bg-[#a7e3bb]" : "bg-[#dadada]"}`} style={{ width: `${(100 * (chose[i] ?? 0)) / most}%`, opacity: 0.55 }} />}
            <span className="relative w-6 shrink-0 font-semibold">{String.fromCharCode(65 + i)}</span><span className="relative min-w-0 flex-1 break-words">{o}</span>
            {chose && <span className="relative tabular-nums font-semibold">{chose[i] ?? 0}</span>}
            {(right || (mine && q.answer)) && <span className="relative"><Sign kind={right ? "ok" : "no"} size={21} label={right ? "Right answer" : "Your answer, not right"} /></span>}
          </>;
          return <li key={i}>{onPick ? <button type="button" aria-pressed={!!mine} className={`${look} hover:brightness-95`} onClick={() => onPick(i)}>{inside}</button> : <div className={look}>{inside}</div>}</li>;
        })}
      </ul>
    </div>
  );
}

export function LiveHost({ first }: { first: HostView }) {
  const [v, setV] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = first.id;
  const load = useCallback(async () => { const x = await hostView(id).catch(() => undefined); if (x) setV(x); }, [id]);
  const left = useLeft(v.left, `${v.seq}${v.state}`);
  useEffect(() => { if (v.state !== "open") return; const t = setInterval(load, 3000); return () => clearInterval(t); }, [v.state, load]);
  const go = (to: "next" | "show" | "end") => start(async () => { setProblem(null); const r = await moveQuiz(id, to); if (!r.ok) setProblem(r.error); await load(); });
  const last = v.seq >= v.total, all = v.state === "open" && !!v.class && (v.answered ?? 0) >= v.class;
  return (
    <div>
      <PageHead title={v.title} back={{ href: "?live=list", label: "Live quiz" }}>
        {v.state !== "ready" && v.state !== "ended" && !last && <Btn disabled={pending} onClick={() => go("end")}>End the quiz</Btn>}
        {v.state === "ready" && <Btn kind="primary" disabled={pending} onClick={() => go("next")}>Show question 1</Btn>}
        {v.state === "open" && <Btn kind="primary" disabled={pending} onClick={() => go("show")}>Show the answer</Btn>}
        {v.state === "shown" && <Btn kind="primary" disabled={pending} onClick={() => go(last ? "end" : "next")}>{last ? "See the result" : "Next question"}</Btn>}
      </PageHead>
      {problem && <Note ok={false}>{problem}</Note>}
      {v.state === "ready" ? (
        <section className="max-w-[640px] rounded-[8px] bg-panel p-6">
          <h2 className="mb-2 text-[18px] font-semibold">Ask the class to open Tests, then Join live quiz</h2>
          <p>{v.total} question{v.total === 1 ? "" : "s"}, {v.seconds} seconds each, {v.class} student{v.class === 1 ? "" : "s"} in the class.</p>
        </section>
      ) : v.state === "ended" ? <Result v={v} /> : v.question && (
        <>
          <div className="mb-6 flex flex-wrap items-baseline gap-x-10 gap-y-2 text-[17px]">
            <p>Question <b className="tabular-nums">{v.seq}</b> of {v.total}</p>
            <p aria-live="polite">Answered <b className="tabular-nums">{v.answered ?? 0}</b> of {v.class}</p>
            {v.state === "open" && <p className={left <= 5 ? "text-down" : ""}>{left > 0 && !all ? <><b className="tabular-nums">{left}</b> seconds left</> : <b>{all ? "Everyone has answered" : "Time is up"}</b>}</p>}
          </div>
          <Question q={v.question} chose={v.state === "shown" ? v.chose : null} />
        </>
      )}
    </div>
  );
}

function Result({ v }: { v: HostView }) {
  const asked = v.questions ?? [], students = v.students ?? [];
  if (!students.length) return <Empty icon="classes" title="Nobody answered" />;
  return (
    <div className="grid gap-8 xl:grid-cols-2">
      <section aria-label="Questions">
        <table className="kc-table w-full text-left"><thead><tr><th>Question</th><th className="w-[130px]">Got it right</th></tr></thead>
          <tbody>{asked.map((q) => { const p = q.answered ? Math.round((100 * q.right) / q.answered) : null; return <tr key={q.seq}><td><span className="line-clamp-2">{q.seq}. {q.prompt}</span></td><td className={`tabular-nums ${p != null && p < 50 ? "text-down" : ""}`}>{p == null ? "No answers" : `${q.right} of ${q.answered}`}</td></tr>; })}</tbody></table>
      </section>
      <section aria-label="Students">
        <table className="kc-table w-full text-left"><thead><tr><th>Student</th><th className="w-[130px]">Right</th></tr></thead>
          <tbody>{students.map((s) => <tr key={s.id}><td><StudentName id={s.id} name={s.name} /></td><td className="tabular-nums">{s.right} of {asked.length}</td></tr>)}</tbody></table>
      </section>
    </div>
  );
}

/** The student's phone. */
export function LiveJoin({ first }: { first: LiveView | null }) {
  const [v, setV] = useState(first);
  const [picked, setPicked] = useState<number[]>([]);
  const [sent, setSent] = useState<string | null>(null); // the question answered here, before the server is read again
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const seen = useRef(`${first?.id}:${first?.seq}`); // the question on screen
  const load = useCallback(async () => {
    const x = await liveNow().catch(() => undefined);
    if (x === undefined) return;
    const k = `${x?.id}:${x?.seq}`;
    if (k !== seen.current) { seen.current = k; setPicked([]); setProblem(null); }
    setV(x);
  }, []);
  const live = useLive(v && v.state !== "ended" ? [`exam:lq-${v.id}`] : [], () => { void load(); });
  useEffect(() => { if (v?.state === "ended") return; const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, !v ? 10_000 : live ? 30_000 : 4000); return () => clearInterval(t); }, [v, live, load]);
  const left = useLeft(v?.left, `${v?.seq}${v?.state}`);
  const key = `${v?.id}:${v?.seq}`, mine = v?.picked ?? (sent === key ? picked : null);
  const send = (p: number[]) => start(async () => { if (!v) return; setProblem(null); const r = await answerQuiz(v.id, v.seq, p); if (r.ok) setSent(key); else setProblem(r.error); });
  const choose = (i: number) => { if (!v?.question || pending) return; if (v.question.kind !== "multi") { setPicked([i]); send([i]); } else setPicked(picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]); };
  const canAnswer = v?.state === "open" && !mine && left > 0;
  return (
    <div>
      <PageHead title={v?.title ?? "Live quiz"} back={{ href: "/dashboard/tests", label: "Tests" }} />
      {!v ? <Empty icon="classes" title="No quiz is running" line="It opens here when your teacher starts it." /> : v.state === "ended" ? (
        <section className="max-w-[540px] rounded-[8px] bg-panel p-6"><h2 className="mb-1 font-semibold">The quiz is over</h2><p className="text-[32px] font-semibold tabular-nums">{v.right} <span className="text-[17px] font-normal">right of {v.total}</span></p></section>
      ) : v.question && (
        <>
          <div className="mb-5 flex flex-wrap gap-x-8 gap-y-1"><p>Question <b className="tabular-nums">{v.seq}</b> of {v.total}</p>{v.state === "open" && <p className={left <= 5 ? "text-down" : ""}>{left > 0 ? <><b className="tabular-nums">{left}</b> seconds left</> : <b>Time is up</b>}</p>}<p><b className="tabular-nums">{v.right}</b> right so far</p></div>
          <Question q={v.question} picked={mine ?? picked} onPick={canAnswer ? choose : undefined} />
          <div className="mt-5 space-y-3" aria-live="polite">
            {canAnswer && v.question.kind === "multi" && <Btn kind="primary" disabled={pending || !picked.length} onClick={() => send(picked)}>{pending ? "Sending" : "Send my answer"}</Btn>}
            {problem && <Note ok={false}>{problem}</Note>}
            {v.state === "open" && mine && <p className="font-semibold">Answer sent. Wait for your teacher.</p>}
            {v.state === "shown" && <p className={`flex items-center gap-2 text-[18px] font-semibold ${v.correct ? "text-up" : mine ? "text-down" : ""}`}>{(v.correct || mine) && <Sign kind={v.correct ? "ok" : "no"} size={21} />}{v.correct ? "Right" : mine ? "Not right" : "You did not answer"}</p>}
          </div>
        </>
      )}
    </div>
  );
}
