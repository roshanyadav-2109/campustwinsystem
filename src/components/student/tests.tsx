"use client";
// Tests, quizzes and surveys a student takes. The list is one table: what can be started now, then what is coming, then what is
// over. Pressing a test shows its rules before the time starts. The test itself is TakeTest in src/components/tests.
import { useEffect, useState } from "react";
import Link from "@/components/ui/hover-link";
import { PageHeader } from "@/components/ui/page-header";
import { FactsRow, FactsTable, Icon, SidePanel } from "@/ui/kit";
import { reviewAttempt, type QConfig } from "@/app/dashboard/tests/actions";
import { AnswerFileLink } from "@/components/proctor/proctor";
import { when } from "@/lib/when";
import { Line, num, Records, State } from "./records";

export type StudentTest = {
  id: number; title: string; subject: string; survey: boolean; opens: string; closes: string; minutes: number; questions: number;
  /** open: can be started, continued or taken again now */ stage: "open" | "coming" | "over"; go: "Start" | "Continue" | "Retake" | "Try again" | null; review: { attempt: number; answers: boolean } | null;
  best: number | null; total: number; toMark: number; passMarks: number | null; held: boolean;
  /** 1142: a practice test: taken again and again, no marks */ practice?: { tries: number; limit: number | null; last: number | null } | null;
  code: boolean; location: "inside" | "record" | null; oneDevice: boolean; recorded: boolean; fullscreen: boolean; network: boolean; lateMinutes: number | null;
};
const START = "kc-btn kc-btn-subtle kc-btn-sm", MAIN = "kc-btn kc-btn-primary kc-btn-md";
const ORDER = { open: 0, coming: 1, over: 2 };

export function StudentTests({ live, tests, failed, higherEd }: { /** the name of a quiz running in class now */ live?: string | null; tests: StudentTest[]; failed: boolean; higherEd: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = [...tests].sort((a, b) => ORDER[a.stage] - ORDER[b.stage] || (a.stage === "over" ? b.closes.localeCompare(a.closes) : a.stage === "open" ? a.closes.localeCompare(b.closes) : a.opens.localeCompare(b.opens)));
  const t = tests.find((x) => String(x.id) === open);
  const score = (x: StudentTest) => x.best != null ? <><b>{num(x.best)}</b>/{num(x.total)}</> : null;
  const result = (x: StudentTest, full?: boolean) => x.held ? <State kind="word" word="Not released yet" /> : x.best == null ? null : x.toMark ? <State kind="word" word="Being marked" />
    : x.passMarks != null ? (Number(x.best) >= Number(x.passMarks) ? <State kind="ok" word="Passed" full={full} /> : <State kind="no" word="Not passed" full={full} />) : null;
  const seeWord = (x: StudentTest) => (x.review?.answers ? "See answers" : "See score");
  return (
    <div>
      <PageHeader title="Tests" />
      <div className="mb-5 flex flex-wrap items-center gap-4">{live && <p className="font-semibold">{live} is running in your class now</p>}<Link href="?live=1" className={live ? MAIN : START}>Join live quiz</Link></div>
      {failed ? <Line bad>Your tests could not be loaded. Refresh the page.</Line> : (
        <Records title="Tests" rows={rows} rowKey={(x) => String(x.id)} name={(x) => x.title} open={open} onOpen={setOpen} none={`No tests yet. They come here when your ${higherEd ? "faculty" : "teachers"} set them.`}
          filters={new Set(rows.map((x) => x.stage)).size > 1 && rows.length > 6 ? [{ key: "stage", label: "Show", all: "All tests", options: [{ value: "open", label: "Open now" }, { value: "coming", label: "Coming" }, { value: "over", label: "Over" }], test: (x, v) => x.stage === v }] : []}
          cols={[
            { head: "Test", cell: (x) => (x.survey ? `${x.title}, survey` : x.practice ? `${x.title}, practice` : x.title), lead: true },
            { head: "Subject", cell: (x) => x.subject, width: "17%" },
            { head: "Opens", cell: (x) => when(x.opens), width: "12%" },
            { head: "Closes", cell: (x) => when(x.closes), width: "12%" },
            { head: "Minutes", cell: (x) => x.minutes, align: "c", width: "8%" },
            { head: "Marks", cell: score, align: "c", width: "8%" },
            { head: "Result", cell: (x) => result(x), align: "c", width: "9%" },
          ]}
          act={{ head: "Open", width: "10%", cell: (x) => x.go === "Continue" ? <Link href={`?take=${x.id}`} className={START}>Continue</Link> : x.go ? <button type="button" className={START} aria-expanded={open === String(x.id)} onClick={() => setOpen(String(x.id))}>{x.go}</button>
            : x.stage === "coming" ? "Not open yet" : x.review ? <Link href={`?review=${x.review.attempt}`} className={START}>{seeWord(x)}</Link> : "Closed" }} />
      )}
      <SidePanel open={!!t} title={t?.title ?? ""} onClose={() => setOpen(null)} foot={t && (t.go || t.review) ? <>{t.go && <Link href={`?take=${t.id}`} className={MAIN}>{t.go === "Start" && t.survey ? "Start the survey" : t.go === "Start" ? "Start the test" : t.go}</Link>}{t.review && (!t.go || t.practice) && <Link href={`?review=${t.review.attempt}`} className="kc-btn kc-btn-subtle kc-btn-md">{seeWord(t)}</Link>}</> : undefined}>
        {t && (
          <>
            <FactsTable facts={[["Subject", t.subject], ["Questions", t.questions], ["Time", `${t.minutes} minutes`], ["Opens", when(t.opens)], ["Closes", when(t.closes)], ["Entry closes", t.lateMinutes != null && `${t.lateMinutes} minutes after opening`], ["Marks", score(t)], ["Pass marks", t.passMarks != null && num(t.passMarks)], ["Result", result(t, true)],
              ...(t.practice ? [["Tries so far", t.practice.limit ? `${t.practice.tries} of ${t.practice.limit}` : t.practice.tries], ["Last score", t.practice.last != null && `${num(t.practice.last)}/${num(t.total)}`]] as [string, React.ReactNode][] : [])]} />
            {t.practice && <p className="mt-3">Practice: it does not count for marks.</p>}
            {t.stage !== "over" || t.go ? (
              <>
                <h3 className="mb-3 mt-8 text-[16px] font-semibold">Before you start</h3>
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>The time starts when you open it. Answers are saved as you choose them.</li>
                  {t.code && <li>You need the access code from your teacher.</li>}
                  {t.location === "inside" ? <li>It opens only inside the exam area.</li> : t.location === "record" && <li>Your device must share its location.</li>}
                  {t.oneDevice && <li>Use one device for the whole test.</li>}
                  {t.network && <li>It opens only on the allowed network.</li>}
                  {t.recorded && <li>What you do on the test page is recorded{t.fullscreen ? ", and it runs in full screen" : ""}. No camera is used.</li>}
                </ul>
              </>
            ) : null}
          </>
        )}
      </SidePanel>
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
    <div>
      <PageHeader title="Your answers" back={{ href: "/dashboard/tests", label: "Tests" }} />
      {r === undefined ? <p role="status">Opening your answers</p> : r === null ? <Line bad>Your answers could not be loaded. Refresh the page.</Line> : r.held ? <p>Submitted. The results come here when they are released.</p> : (
        <>
          <FactsRow className="mb-6" facts={[["Score", <b key="s">{r.score != null ? num(r.score) : "Not marked yet"}{r.score != null && r.total != null ? ` of ${num(r.total)}` : ""}</b>], ...(passed != null ? [["Result", <State key="r" kind={passed ? "ok" : "no"} word={passed ? "Passed" : "Not passed"} full />], ["Pass marks", num(r.pass_marks)]] as [string, React.ReactNode][] : []),
            ...(r.to_mark ? [["Still to be marked", r.to_mark === 1 ? "1 written answer" : `${r.to_mark} written answers`]] as [string, React.ReactNode][] : [])]} />
          {!r.answers_shown && <Line>The correct answers are not shown for this test.</Line>}
          <ol className="space-y-3">
            {r.questions?.map((q, i) => (
              <li key={q.id} className="rounded-lg bg-panel p-5">
                <div className="flex items-start justify-between gap-4">
                  <h2 className="text-[16px] font-semibold">{i + 1}. {q.prompt}</h2>
                  <span className={`shrink-0 font-semibold tabular ${q.got != null && Number(q.got) <= 0 ? "text-down" : ""}`}>{q.got == null ? "Not marked yet" : `${num(q.got)}/${num(q.marks)}`}</span>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element -- a picture the teacher added, from private files */}
                {q.image_url && <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="mt-3 max-h-48 rounded-lg" />}
                <dl className="mt-3 space-y-1.5">
                  <div className="flex gap-3"><dt className="w-32 shrink-0">Your answer</dt><dd className="min-w-0 whitespace-pre-wrap break-words font-medium">{q.kind === "file" ? (q.given && typeof q.given === "object" ? <AnswerFileLink attempt={attemptId} question={q.id} name={(q.given as { name?: string }).name} /> : "No file") : said(q, q.given)}</dd></div>
                  {!["short", "long", "file"].includes(q.kind) && q.answer != null && <div className="flex gap-3"><dt className="w-32 shrink-0">Correct answer</dt><dd className="min-w-0 font-medium">{said(q, q.answer)}</dd></div>}
                  {q.feedback && <div className="flex gap-3"><dt className="w-32 shrink-0">Teacher&apos;s note</dt><dd className="min-w-0">{q.feedback}</dd></div>}
                </dl>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/** Something to do or know before a test can open, or after it is over. */
export function TestStep({ title, problem, children, foot }: { title: string; problem?: string | null; children?: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <section className="max-w-[540px] rounded-lg bg-panel p-6">
      <h2 className="text-[18px] font-semibold">{title}</h2>
      {children && <div className="mt-3 space-y-3">{children}</div>}
      {problem && <p role="alert" className="kc-warn mt-4"><Icon name="warning-circle" size={18} />{problem}</p>}
      <div className="mt-6 flex flex-wrap gap-2">{foot}<Link href="/dashboard/tests" className="kc-btn kc-btn-ghost kc-btn-md">Back to tests</Link></div>
    </section>
  );
}
