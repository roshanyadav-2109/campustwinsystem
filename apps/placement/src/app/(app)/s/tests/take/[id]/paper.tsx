"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Paper } from "@/lib/tests";
import { btnPrimary } from "@/components/ui";
import { saveAnswers, submitTest } from "../../actions";

// The test paper. Answers are saved to the server as they change; the server's clock decides when time is up (answers after the
// deadline are refused there). The countdown here is only a display, corrected by every save.
type Ans = Record<string, unknown>;

export function TestPaper({ p }: { p: Paper }) {
  const [ans, setAns] = useState<Ans>(p.answers ?? {});
  const [left, setLeft] = useState(p.seconds_left);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<Ans>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);
  const router = useRouter();

  async function flush() {
    const batch = pending.current;
    pending.current = {};
    if (!Object.keys(batch).length) return;
    const r = await saveAnswers(p.attempt, batch);
    if (r.ok && r.finished) { router.push(`/s/tests/result/${p.attempt}`); return; }
    if (r.ok && typeof r.seconds_left === "number") { setLeft(r.seconds_left); setMsg(null); }
    else if (!r.ok) setMsg(r.error ?? "Could not save. Check your connection.");
  }
  function set(qid: number, v: unknown) {
    setAns((a) => ({ ...a, [qid]: v }));
    pending.current[qid] = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  }
  async function finish() {
    if (finished.current) return;
    finished.current = true;
    setBusy(true);
    if (timer.current) clearTimeout(timer.current);
    const r = await submitTest(p.attempt, { ...pending.current });
    pending.current = {};
    router.push(r.ok ? `/s/tests/result/${p.attempt}` : "/s/tests");
  }
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left <= 0) void finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");
  const answered = p.questions.filter((q) => ans[q.id] != null && ans[q.id] !== "" && !(Array.isArray(ans[q.id]) && (ans[q.id] as unknown[]).length === 0)).length;
  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5">
        <span className="text-[14px] font-medium text-cx-text">{p.test}</span>
        <span className="text-[13.5px] text-cx-text-2">{answered} of {p.questions.length} answered{p.negative_marking > 0 ? ` · wrong answers lose ${p.negative_marking * 100}% of the marks` : ""}</span>
        <span role="timer" aria-live="off" className={"font-mono text-[16px] " + (left < 60 ? "text-cx-bad" : "text-cx-text")}>{mm}:{ss}</span>
        <button type="button" disabled={busy} onClick={() => { if (confirm("Hand in now? You cannot change answers afterwards.")) void finish(); }}
          className={btnPrimary}>Hand in</button>
      </div>
      {msg && <p role="alert" className="text-[13px] text-cx-bad">{msg}</p>}
      <ol className="space-y-3">
        {p.questions.map((q, n) => (
          <li key={q.id} className="rounded-md border border-cx-line bg-cx-card p-4">
            <p className="text-[12.5px] text-cx-muted">Question {n + 1} · {q.topic} · {q.marks} marks</p>
            <p className="mt-1 whitespace-pre-line text-[14px] text-cx-text">{q.body}</p>
            <div className="mt-2 space-y-1.5">
              {q.kind === "numeric" ? (
                <input type="text" inputMode="decimal" aria-label="Your answer" defaultValue={typeof ans[q.id] === "string" ? String(ans[q.id]) : ""}
                  onChange={(e) => set(q.id, e.target.value.trim() || null)} className="h-9 w-48 rounded-md border border-cx-line-strong bg-cx-card px-3 text-[14px]" />
              ) : q.options.map((o) => {
                const cur = Array.isArray(ans[q.id]) ? (ans[q.id] as number[]) : [];
                const multi = q.kind === "multi";
                return (
                  <label key={o.i} className="flex items-start gap-2 text-[14px]">
                    <input type={multi ? "checkbox" : "radio"} name={`q${q.id}`} checked={cur.includes(o.i)} className="mt-1"
                      onChange={(e) => set(q.id, multi ? (e.target.checked ? [...cur, o.i] : cur.filter((x) => x !== o.i)) : [o.i])} />
                    <span>{o.text}</span>
                  </label>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
