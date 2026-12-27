"use client";
// How a test reads at a glance (owner, 27 Dec 2026): right is green with a tick, wrong is red with a cross, not answered is grey.
// The sign and a word always stand with the colour, so nobody depends on colour alone. Used by the student's own answers and
// by the teacher's side panel.
import type { QConfig, reviewAttempt } from "@/app/dashboard/tests/actions";
import { num } from "@/components/student/records";
import { Sign } from "@/ui/kit";

type Q = NonNullable<NonNullable<Awaited<ReturnType<typeof reviewAttempt>>>["questions"]>[number];
export type Verdict = "right" | "part" | "wrong" | "none" | "wait" | "free";

const blank = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.every((x) => x == null || x === ""));
/** free: a question that carries no marks. wait: a written answer the teacher has not marked yet. */
export function verdictOf(q: Q): Verdict {
  if (!(Number(q.marks) > 0)) return "free";
  if (blank(q.given)) return "none";
  if (q.got == null) return "wait";
  return Number(q.got) >= Number(q.marks) ? "right" : Number(q.got) > 0 ? "part" : "wrong";
}
const WORD: Record<Verdict, string> = { right: "Correct", part: "Partly correct", wrong: "Wrong", none: "Not answered", wait: "Not marked yet", free: "" };
const FILL: Record<Verdict, string> = { right: "bg-[#1f9d55] text-white", part: "bg-[#2563eb] text-white", wrong: "bg-[#d92d2d] text-white", none: "bg-[#d5d8dc] text-ink-900", wait: "bg-white text-ink-900", free: "bg-white text-ink-900" };
const INK: Record<Verdict, string> = { right: "text-[#0b7a35]", part: "text-[#1d4ed8]", wrong: "text-[#c2161c]", none: "", wait: "", free: "" };

/** What a question did to the score: +2, 0, or -0.5 where wrong answers lose marks (owner, 27 Dec 2026: +2 and -2, not 2/2). */
const change = (got: number) => (got > 0 ? `+${num(got)}` : got < 0 ? `\u2212${num(-got)}` : "0");

/** "Correct +2" at the end of a question's heading. */
export function QuestionVerdict({ q }: { q: Q }) {
  const v = verdictOf(q);
  if (v === "free") return null;
  return (
    <span className={`flex shrink-0 items-center gap-2 text-[14.5px] font-semibold ${INK[v]}`}>
      {(v === "right" || v === "wrong") && <Sign kind={v === "right" ? "ok" : "no"} size={18} />}{WORD[v]}
      {q.got != null && <span className="tabular-nums">{change(Number(q.got))}{v === "part" ? ` of ${num(q.marks)}` : ""}</span>}
    </span>
  );
}

/** The whole test in one look: how many right, wrong and left out, then every question as a coloured number that jumps to it. */
export function VerdictMap({ questions, at }: { questions: Q[]; /** start of each question's id on the page */ at: string }) {
  const all = questions.map(verdictOf), count = (v: Verdict) => all.filter((x) => x === v).length;
  const parts = (["right", "part", "wrong", "none", "wait"] as const).map((v) => [v, count(v)] as const).filter(([, n]) => n > 0);
  if (!parts.length) return null;
  return (
    <section className="rounded-[8px] bg-panel p-5" aria-label="Question by question">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-[3px]" aria-hidden>{parts.map(([v, n]) => <span key={v} className={FILL[v]} style={{ flexGrow: n, flexBasis: 0 }} />)}</div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">{parts.map(([v, n]) => (
        <li key={v} className="flex items-center gap-2 text-[14.5px]">
          {v === "right" || v === "wrong" ? <Sign kind={v === "right" ? "ok" : "no"} size={18} /> : <span aria-hidden className={`h-3 w-3 rounded-[3px] ${FILL[v]}`} />}
          <span className={INK[v]}>{WORD[v]}</span><b className="font-semibold tabular-nums">{n}</b>
        </li>
      ))}</ul>
      {questions.length > 1 && <ol className="mt-4 flex flex-wrap gap-1.5">{all.map((v, i) => (
        <li key={questions[i].id}><a href={`#${at}${questions[i].id}`} aria-label={`Question ${i + 1}${WORD[v] ? `, ${WORD[v].toLowerCase()}` : ""}`}
          className={`grid h-9 w-9 place-items-center rounded-[6px] text-[14px] font-semibold tabular-nums hover:brightness-95 ${FILL[v]}`}>{i + 1}</a></li>
      ))}</ol>}
    </section>
  );
}

function Row({ tone, children, note }: { tone: "ok" | "no" | "plain"; children: React.ReactNode; note?: string }) {
  const look = tone === "ok" ? "bg-[#dcf5e4]" : tone === "no" ? "bg-[#fde3e3]" : "bg-white";
  return (
    <li className={`flex items-center gap-3 rounded-[6px] px-3 py-2.5 ${look}`}>
      <span className="grid h-[18px] w-[18px] shrink-0 place-items-center">{tone !== "plain" && <Sign kind={tone} size={18} />}</span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{children}</span>
      {note && <span className={`shrink-0 text-[13px] font-semibold ${tone === "ok" ? "text-[#0b7a35]" : tone === "no" ? "text-[#c2161c]" : ""}`}>{note}</span>}
    </li>
  );
}

/** What was answered and what was right. `said` puts an answer in words, for the kinds that have no choices to show. */
export function AnswerView({ q, said, mine, children }: { q: Q; said: (q: Q, v: unknown) => string; /** "Your answer", or "Answer" for the teacher */ mine: string; /** a file to open */ children?: React.ReactNode }) {
  const v = verdictOf(q), known = q.answer != null && v !== "free";
  const own = v === "right" ? "ok" : v === "wrong" ? "no" : "plain";
  if (children) return <ul className="mt-3 space-y-1.5"><Row tone={own} note={mine}>{children}</Row></ul>;
  const choice = q.kind === "single" || q.kind === "dropdown" || q.kind === "multi" || q.kind === "truefalse";
  if (choice) {
    const bool = q.kind === "truefalse", options = bool ? ["True", "False"] : q.options;
    const has = (a: unknown, i: number) => (a == null ? false : bool ? (a === true) === (i === 0) : Array.isArray(a) ? a.includes(i) : Number(a) === i);
    return (
      <ul className="mt-3 space-y-1.5">{options.map((o, i) => {
        const picked = has(q.given, i), right = known && has(q.answer, i);
        // without the correct answers, only the choice that was made is coloured, by the marks it got
        const tone = right ? "ok" : picked ? (known ? "no" : own) : "plain";
        return <Row key={i} tone={tone} note={picked && right ? `${mine}, correct` : picked ? mine : right ? "Correct answer" : undefined}>{o}</Row>;
      })}</ul>
    );
  }
  const config = (q as { config?: QConfig }).config;
  if (q.kind === "grid" && Array.isArray(q.given)) {
    const key = known && Array.isArray(q.answer) ? (q.answer as (number | null)[]) : null;
    return (
      <ul className="mt-3 space-y-1.5">{(q.given as (number | null)[]).map((c, r) => {
        const right = key ? key[r] == null || key[r] === c : null;
        return <Row key={r} tone={right == null || key?.[r] == null ? "plain" : right ? "ok" : "no"} note={right === false ? `Correct answer: ${q.options[key![r]!]}` : undefined}>{config?.rows?.[r] ?? r + 1}: {c == null ? "not answered" : q.options[c]}</Row>;
      })}</ul>
    );
  }
  const written = q.kind === "short" || q.kind === "long";
  return (
    <ul className="mt-3 space-y-1.5">
      <Row tone={own} note={v === "right" ? `${mine}, correct` : mine}>{blank(q.given) ? "Not answered" : said(q, q.given)}</Row>
      {!written && known && v !== "right" && <Row tone="ok" note="Correct answer">{said(q, q.answer)}</Row>}
    </ul>
  );
}
