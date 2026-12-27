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

const HUE: Record<Verdict, string> = { right: "#1f9d55", part: "#2563eb", wrong: "#d92d2d", none: "#c9cdd2", wait: "#e8c14a", free: "none" };
const CHOICE = new Set(["single", "dropdown", "multi", "truefalse"]);
const LETTER = (i: number) => String.fromCharCode(65 + i);
const optionsOf = (q: Q) => (q.kind === "truefalse" ? ["True", "False"] : q.options);
const holds = (q: Q, a: unknown, i: number) => (a == null ? false : q.kind === "truefalse" ? (a === true) === (i === 0) : Array.isArray(a) ? a.includes(i) : Number(a) === i);

/** One question of the answer sheet: its bubbles as on an OMR sheet, or a word where there is nothing to choose from. */
function SheetRow({ q, no, at }: { q: Q; no: number; at: string }) {
  const v = verdictOf(q), known = q.answer != null && v !== "free", opts = CHOICE.has(q.kind) ? optionsOf(q) : null;
  const told = [WORD[v]]; // the same in words, for a screen reader
  const bubbles = opts?.map((_, i) => {
    const picked = holds(q, q.given, i), right = known && holds(q, q.answer, i), name = q.kind === "truefalse" ? (i ? "F" : "T") : LETTER(i);
    if (picked) told.push(`chose ${name}`);
    if (right && !picked) told.push(`right answer ${name}`);
    const look = picked ? (known ? (right ? "right" : "wrong") : v === "wrong" || v === "right" ? v : "picked") : right ? "missed" : undefined;
    return <i key={i} data-look={look}>{name}</i>;
  });
  return (
    <li>
      <a href={`#${at}${q.id}`} aria-label={`Question ${no}: ${told.filter(Boolean).join(", ")}`}>
        <b className="sheet-no">{no}</b>
        <span className="sheet-pick">{bubbles ?? <span className={`flex items-center gap-2 ${INK[v]}`}>{(v === "right" || v === "wrong") && <Sign kind={v === "right" ? "ok" : "no"} size={18} />}{WORD[v] || "Answered"}</span>}</span>
        {q.got != null && v !== "free" && <b className={`sheet-got ${INK[v]}`}>{change(Number(q.got))}</b>}
      </a>
    </li>
  );
}

/** The whole test in one look: a ring of right, wrong and left out round the score, then the answer sheet, question by question:
 *  what was chosen, what was right, the marks it brought (owner, 28 Dec 2026). A row jumps to its question. */
export function VerdictMap({ questions, at, centre, below }: { questions: Q[]; /** start of each question's id on the page */ at: string; /** the score, inside the ring */ centre?: React.ReactNode; /** passed or not, beside the ring */ below?: React.ReactNode }) {
  const all = questions.map(verdictOf), count = (v: Verdict) => all.filter((x) => x === v).length;
  const parts = (["right", "part", "wrong", "none", "wait"] as const).map((v) => [v, count(v)] as const).filter(([, n]) => n > 0);
  if (!parts.length) return null;
  const total = parts.reduce((n, [, x]) => n + x, 0), round = 2 * Math.PI * 52, gap = parts.length > 1 ? 4 : 0;
  const choices = questions.some((q) => CHOICE.has(q.kind)), known = questions.some((q) => q.answer != null);
  const missed = known && questions.some((q) => CHOICE.has(q.kind) && verdictOf(q) !== "right" && verdictOf(q) !== "free");
  return (
    <section className="sheet" aria-label="Question by question">
      <div className="sheet-top">
        <div className="sheet-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">{parts.map(([v, n], i) => {
            const from = parts.slice(0, i).reduce((x, [, y]) => x + y, 0) / total * round, long = n / total * round;
            return <circle key={v} cx="60" cy="60" r="52" fill="none" stroke={HUE[v]} strokeWidth="11" strokeDasharray={`${Math.max(1, long - gap)} ${round}`} strokeDashoffset={-from} transform="rotate(-90 60 60)" />;
          })}</svg>
          <div>{centre ?? <><b>{count("right")}<small>/{total}</small></b><span>correct</span></>}</div>
        </div>
        <div className="sheet-sum">
          {below}
          <ul>{parts.map(([v, n]) => (
            <li key={v}>{v === "right" || v === "wrong" ? <Sign kind={v === "right" ? "ok" : "no"} size={20} /> : <i aria-hidden style={{ background: HUE[v] }} />}<b>{n}</b><span>{WORD[v]}</span></li>
          ))}</ul>
        </div>
      </div>
      <ol className="sheet-rows">{questions.map((q, i) => <SheetRow key={q.id} q={q} no={i + 1} at={at} />)}</ol>
      {choices && known && (
        <p className="sheet-key" aria-hidden>
          <span><i data-look="right">A</i>Chosen, correct</span>
          {count("wrong") + count("part") > 0 && <span><i data-look="wrong">A</i>Chosen, wrong</span>}
          {missed && <span><i data-look="missed">A</i>The right answer</span>}
        </p>
      )}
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
  if (CHOICE.has(q.kind)) {
    return (
      <ul className="mt-3 space-y-1.5">{optionsOf(q).map((o, i) => {
        const picked = holds(q, q.given, i), right = known && holds(q, q.answer, i);
        // without the correct answers, only the choice that was made is coloured, by the marks it got
        const tone = right ? "ok" : picked ? (known ? "no" : own) : "plain";
        return <Row key={i} tone={tone} note={picked && right ? `${mine}, correct` : picked ? mine : right ? "Correct answer" : undefined}>{q.kind !== "truefalse" && <b className="mr-3 font-semibold">{LETTER(i)}</b>}{o}</Row>;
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
