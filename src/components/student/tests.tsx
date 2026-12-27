"use client";
// Tests, quizzes and surveys a student takes. Each one is a card (owner, 28 Dec 2026: tables are for
// records such as attendance, not for tests): open now, coming, finished. A test opens in its own tab, in full screen; its
// rules come first there (ReadyStep). The test itself is TakeTest in src/components/tests.
import { AnswerView, QuestionVerdict, VerdictMap } from "@/components/tests/verdict";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { PageHeader } from "@/components/ui/page-header";
import { Icon, Sign } from "@/ui/kit";
import { Empty } from "@/ui/parts";
import { Counts } from "@/components/tests/exam-screen";
import { reviewAttempt, type QConfig } from "@/app/dashboard/tests/actions";
import { AnswerFileLink } from "@/components/proctor/proctor";
import { when } from "@/lib/when";
import { Line, num, State } from "./records";

export type StudentTest = {
  id: number; title: string; subject: string; survey: boolean; opens: string; closes: string; minutes: number; questions: number;
  /** open: can be started, continued or taken again now */ stage: "open" | "coming" | "over"; go: "Start" | "Continue" | "Retake" | "Try again" | null; review: { attempt: number; answers: boolean } | null;
  best: number | null; total: number; toMark: number; passMarks: number | null; held: boolean;
  /** 1142: a practice test: taken again and again, no marks */ practice?: { tries: number; limit: number | null; last: number | null } | null;
  code: boolean; location: "inside" | "record" | null; oneDevice: boolean; recorded: boolean; fullscreen: boolean; network: boolean; lateMinutes: number | null;
};
const ORDER = { open: 0, coming: 1, over: 2 };
const GROUP = { open: "Open now", coming: "Coming", over: "Finished" };
const n = (x: number, w: string) => [x, x === 1 ? w : `${w}s`] as [number, string];

/** One test. Open: what it asks for and the button to press. Finished: the score and whether it was passed. */
function TestCard({ t }: { t: StudentTest }) {
  const p = t.practice, scored = t.best != null && !t.held;
  const passed = scored && !t.toMark && t.passMarks != null && !p ? Number(t.best) >= Number(t.passMarks) : null;
  const again = t.go === "Try again" || t.go === "Retake";
  const over = t.stage === "over" && !t.survey;
  return (
    <li><div className="test-card">
      <div className="test-head"><p className="test-sub">{t.subject}</p><h3 title={t.title}>{t.title}</h3></div>
      <div className="test-main">
      {over ? (
        <div className="test-score">
          {scored ? <><span className="big-score">{num(Number(t.best))}<small> / {num(t.total)}</small></span>
            {t.toMark ? "Being marked" : passed != null && <State kind={passed ? "ok" : "no"} word={passed ? "Passed" : "Not passed"} full />}</>
            : t.held ? "Result not released yet" : t.review ? "Being marked" : <State kind="no" word="Not attempted" full />}
        </div>
      ) : <Counts items={[n(t.minutes, "minute"), n(t.questions, "question"), ...(t.survey || p ? [] : [n(Number(t.total), "mark")])]} />}
      </div>
      <div className="test-facts">
      {p && p.last != null && !over && <p className="test-when"><Icon name="exam" size={18} /><span>Last score <b>{num(p.last)}/{num(t.total)}</b></span></p>}
      {p?.limit != null && <p className="test-when"><Icon name="arrow-clockwise" size={18} />{p.tries} of {p.limit} tries used</p>}
      <p className="test-when"><Icon name="clock" size={18} />{t.stage === "coming" ? `Opens ${when(t.opens)}` : `${t.stage === "open" && !again ? "Closes" : t.stage === "open" ? "Open until" : "Closed"} ${when(t.closes)}`}</p>
      {t.lateMinutes != null && t.stage !== "over" && <p className="test-when"><Icon name="lock" size={18} />Entry closes {t.lateMinutes} minutes after opening</p>}
      </div>
      <div className="test-end">
        {/* the test has its own tab; no noreferrer, so that "Back to tests" there can close it */}
        {t.go && <a href={`?take=${t.id}`} target="_blank" rel="opener" className={`kc-btn kc-btn-md ${again ? "kc-btn-again" : "kc-btn-go"}`}>{t.go === "Start" ? (t.survey ? "Answer the survey" : "Attempt") : t.go}</a>}
        {t.review && (!t.go || p) && <Link href={`?review=${t.review.attempt}`} className="kc-btn kc-btn-subtle kc-btn-md">{t.review.answers ? "See answers" : "See score"}</Link>}
      </div>
    </div></li>
  );
}

export function StudentTests({ live, tests, failed, higherEd }: { /** the name of a quiz running in class now */ live?: string | null; tests: StudentTest[]; failed: boolean; higherEd: boolean }) {
  const router = useRouter();
  // a test is taken in its own tab: coming back here shows its score at once
  useEffect(() => { const f = () => { if (document.visibilityState === "visible") router.refresh(); }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, [router]);
  const [all, setAll] = useState(false);
  const rows = [...tests].sort((a, b) => ORDER[a.stage] - ORDER[b.stage] || (a.stage === "over" ? b.closes.localeCompare(a.closes) : a.stage === "open" ? a.closes.localeCompare(b.closes) : a.opens.localeCompare(b.opens)));
  return (
    <div>
      <PageHeader title="Tests" />
      <section className="live-card" data-on={live ? "" : undefined} aria-label="Live quiz">
        <div className="min-w-0">{live ? <><p className="live-now"><i aria-hidden />Live now in your class</p><h2>{live}</h2></> : <><h2>Live quiz</h2><p>When your {higherEd ? "faculty" : "teacher"} starts a quiz in class, join it here.</p></>}</div>
        <Link href="?live=1" className={`kc-btn kc-btn-md ${live ? "kc-btn-go" : "kc-btn-subtle"}`}>{live ? "Join now" : "Join live quiz"}</Link>
      </section>
      {failed ? <Line bad>Your tests could not be loaded. Refresh the page.</Line> : !rows.length ? <Empty art="no-exams" title="No tests yet" /> : (["open", "coming", "over"] as const).map((stage) => {
        const list = rows.filter((x) => x.stage === stage), shown = stage === "over" && !all ? list.slice(0, 9) : list;
        return list.length > 0 && (
          <section key={stage} className="test-group" aria-labelledby={`tests-${stage}`}>
            <h2 id={`tests-${stage}`}>{GROUP[stage]}</h2>
            <ul className="test-cards">{shown.map((t) => <TestCard key={t.id} t={t} />)}</ul>
            {shown.length < list.length && <p className="mt-5 text-center"><button type="button" className="kc-btn kc-btn-subtle kc-btn-md" onClick={() => setAll(true)}>Show all {list.length}</button></p>}
          </section>
        );
      })}
    </div>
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

/** The student's own answers after a test: the score first, then each question with its marks. */
export function StudentReview({ attemptId }: { attemptId: number }) {
  const [r, setR] = useState<Reviewed | null | undefined>(undefined);
  useEffect(() => { let live = true; reviewAttempt(attemptId).then((x) => { if (live) setR(x); }, () => { if (live) setR(null); }); return () => { live = false; }; }, [attemptId]);
  const passed = r && r.pass_marks != null && r.score != null && !r.to_mark ? Number(r.score) >= Number(r.pass_marks) : null;
  return (
    <div className="mx-auto max-w-[860px]">
      <h1 className="mb-6 text-center text-[24px] font-semibold leading-8">Your answers</h1>
      {r === undefined ? <p role="status">Opening your answers</p> : r === null ? <Line bad>Your answers could not be loaded. Refresh the page.</Line> : r.held ? <p>Submitted. The results come here when they are released.</p> : (
        <>
          <section className="exam-step mb-6">
            {passed != null && <Sign kind={passed ? "ok" : "no"} size={48} />}
            {r.score != null ? <p className="big-score">{num(r.score)}{r.total != null && <small> / {num(r.total)}</small>}</p> : <h2>Not marked yet</h2>}
            {passed != null && <h2>{passed ? "Passed" : "Not passed"}</h2>}
            {passed != null && <p>{num(r.pass_marks)} marks needed to pass</p>}
            {!!r.to_mark && <p>{r.to_mark === 1 ? "1 written answer" : `${r.to_mark} written answers`} still to be marked</p>}
          </section>
          {!!r.questions?.length && <div className="mb-6"><VerdictMap questions={r.questions} at="q" /></div>}
          {!r.answers_shown && <Line>The correct answers are not shown for this test.</Line>}
          <ol className="space-y-3">
            {r.questions?.map((q, i) => (
              <li key={q.id} id={`q${q.id}`} className="scroll-mt-20 rounded-lg bg-panel p-5">
                <div className="flex items-start justify-between gap-4">
                  <h2 className="text-[16px] font-semibold">{i + 1}. {q.prompt}</h2>
                  <QuestionVerdict q={q} />
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element -- a picture the teacher added, from private files */}
                {q.image_url && <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="mt-3 max-h-48 rounded-lg" />}
                <AnswerView q={q} said={said} mine="Your answer">{q.kind === "file" ? (q.given && typeof q.given === "object" ? <AnswerFileLink attempt={attemptId} question={q.id} name={(q.given as { name?: string }).name} /> : "No file") : undefined}</AnswerView>
                {q.feedback && <p className="mt-3"><b className="font-semibold">Teacher&apos;s note</b> {q.feedback}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
