"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveTestAnswers } from "../../test-actions";

export type Paper = {
  attempt: number; status: string; test: string; instructions?: string | null; seconds_left?: number; max_tab_switches?: number | null; tab_switches?: number;
  answers?: Record<string, unknown>; sections?: string[]; score?: number | null; max_score?: number | null;
  questions?: { id: number; s: number; kind: "single" | "multi" | "number" | "text"; prompt: string; marks: number; negative: number; options: { i: number; t: string }[] | null }[];
};

const btn = "inline-flex h-9 items-center justify-center rounded-md px-4 text-[13.5px] font-medium";
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// The test window: a timer from the server's clock, answers saved every 20 seconds and on every change (after a short pause), leaving the
// tab or full screen and copy / paste counted and sent with the next save. When time is over or the test ends by itself, it is handed in.
export function TestRoom({ code, app, paper }: { code: string; app: number; paper: Paper }) {
  const [answers, setAnswers] = useState<Record<string, unknown>>(paper.answers ?? {});
  const [left, setLeft] = useState(paper.seconds_left ?? 0);
  const [status, setStatus] = useState(paper.status);
  const [note, setNote] = useState<string | null>(null);
  const [tabs, setTabs] = useState(paper.tab_switches ?? 0);
  const [section, setSection] = useState(0);
  const [fsOn, setFsOn] = useState(false);
  const events = useRef<{ e: string; at: string }[]>([]);
  const dirty = useRef(false);
  const latest = useRef(answers);
  useEffect(() => { latest.current = answers; }, [answers]);

  const save = useCallback(async (submit = false) => {
    const ev = events.current; events.current = [];
    const r = await saveTestAnswers(code, app, latest.current, ev, submit);
    if ("error" in r) { events.current = [...ev, ...events.current]; setNote(r.error); return; }
    dirty.current = false;
    setNote(null); setLeft(r.seconds_left); setTabs(r.tab_switches);
    if (r.status !== "in_progress") { setStatus(r.status); setNote(r.end_reason ?? null); }
  }, [code, app]);

  useEffect(() => {
    if (status !== "in_progress") return;
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    const every = setInterval(() => { void save(false); }, 20000);
    const log = (e: string) => events.current.push({ e, at: new Date().toISOString() });
    const vis = () => { if (document.visibilityState === "hidden") { log("tab"); void save(false); } };
    const fs = () => { const on = !!document.fullscreenElement; setFsOn(on); if (!on) log("fullscreen"); };
    const copy = () => log("copy"), paste = () => log("paste");
    document.addEventListener("visibilitychange", vis); document.addEventListener("fullscreenchange", fs);
    document.addEventListener("copy", copy); document.addEventListener("paste", paste);
    return () => { clearInterval(tick); clearInterval(every); document.removeEventListener("visibilitychange", vis); document.removeEventListener("fullscreenchange", fs);
      document.removeEventListener("copy", copy); document.removeEventListener("paste", paste); };
  }, [status, save]);

  useEffect(() => { if (status === "in_progress" && left === 0) void save(true); }, [left, status, save]);
  useEffect(() => {
    if (!dirty.current || status !== "in_progress") return;
    const t = setTimeout(() => { void save(false); }, 1500);
    return () => clearTimeout(t);
  }, [answers, status, save]);

  const set = (q: number, v: unknown) => { dirty.current = true; setAnswers((a) => ({ ...a, [q]: v })); };

  if (status !== "in_progress" || !paper.questions) {
    return (
      <div className="rounded-[10px] border border-cx-line bg-cx-card p-6">
        <h1 className="text-[20px] font-semibold text-cx-text">{paper.test}</h1>
        <p className="mt-2 text-[14px] text-cx-text-2">{status === "void" ? "This result was cancelled by the institution." : "Your test has been handed in. Thank you."}{note ? ` (${note})` : ""}</p>
        {paper.score != null && paper.max_score != null && <p className="mt-2 text-[14px] text-cx-text">Your score: {paper.score} out of {paper.max_score}</p>}
        <a href={`/apply/${code}`} className="mt-4 inline-block text-[14px] font-medium text-cx-link hover:underline">Back to your applications</a>
      </div>
    );
  }
  const secs = paper.sections ?? ["Questions"];
  const qs = paper.questions.filter((q) => q.s === section);
  const answered = paper.questions.filter((q) => { const v = answers[q.id]; return v != null && v !== "" && !(Array.isArray(v) && !v.length); }).length;
  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-cx-line bg-cx-card px-5 py-3">
        <div><p className="text-[15px] font-semibold text-cx-text">{paper.test}</p><p className="text-[12.5px] text-cx-muted">{answered} of {paper.questions.length} answered · saved as you go</p></div>
        <div className="flex items-center gap-3">
          {!fsOn && <button type="button" className={`${btn} border border-cx-line-strong bg-cx-card text-cx-text`} onClick={() => { void document.documentElement.requestFullscreen?.().catch(() => {}); }}>Full screen</button>}
          <p className={`text-[20px] font-semibold tabular-nums ${left < 300 ? "text-cx-bad" : "text-cx-text"}`} aria-live="polite">{mmss(left)}</p>
        </div>
      </div>
      {paper.max_tab_switches != null && <p className="text-[13px] text-cx-muted">Stay on this page: leaving it {paper.max_tab_switches} times ends the test. So far: {tabs}.</p>}
      {note && <p role="alert" className="text-[13px] text-cx-bad">{note}</p>}
      {paper.instructions && section === 0 && <p className="whitespace-pre-wrap rounded-[10px] border border-cx-line bg-cx-card px-5 py-3 text-[13.5px] text-cx-text-2">{paper.instructions}</p>}
      {secs.length > 1 && (
        <div className="flex flex-wrap gap-2">{secs.map((s, i) => (
          <button key={i} type="button" onClick={() => setSection(i)} className={`rounded-md border px-3 py-1.5 text-[13px] ${i === section ? "border-cx-text text-cx-text" : "border-cx-line text-cx-muted"}`}>{s}</button>
        ))}</div>
      )}
      <ol className="space-y-3">
        {qs.map((q, n) => (
          <li key={q.id} className="rounded-[10px] border border-cx-line bg-cx-card px-5 py-4">
            <p className="whitespace-pre-wrap text-[14.5px] text-cx-text"><span className="mr-1 text-cx-muted">{n + 1}.</span>{q.prompt}</p>
            <p className="mt-0.5 text-[12px] text-cx-muted">{q.marks} marks{q.negative ? `, minus ${q.negative} if wrong` : ""}</p>
            <div className="mt-3 space-y-2">
              {q.kind === "single" && q.options?.map((o) => (
                <label key={o.i} className="flex items-start gap-2 text-[14px] text-cx-text"><input type="radio" name={`q${q.id}`} checked={answers[q.id] === o.i} onChange={() => set(q.id, o.i)} className="mt-1 h-4 w-4 accent-cx-text" />{o.t}</label>
              ))}
              {q.kind === "single" && answers[q.id] != null && <button type="button" className="text-[12.5px] text-cx-muted hover:underline" onClick={() => set(q.id, null)}>Clear my answer</button>}
              {q.kind === "multi" && q.options?.map((o) => {
                const cur = Array.isArray(answers[q.id]) ? (answers[q.id] as number[]) : [];
                return <label key={o.i} className="flex items-start gap-2 text-[14px] text-cx-text"><input type="checkbox" checked={cur.includes(o.i)} onChange={(e) => set(q.id, e.target.checked ? [...cur, o.i] : cur.filter((x) => x !== o.i))} className="mt-1 h-4 w-4 accent-cx-text" />{o.t}</label>;
              })}
              {q.kind === "number" && <input inputMode="decimal" value={String(answers[q.id] ?? "")} onChange={(e) => set(q.id, e.target.value.replace(/[^0-9.\-]/g, "").slice(0, 30))} className="w-48 rounded-md border border-cx-line-strong px-2.5 py-1.5 text-[14px]" aria-label="Your answer" />}
              {q.kind === "text" && <textarea rows={6} maxLength={6000} value={String(answers[q.id] ?? "")} onChange={(e) => set(q.id, e.target.value)} className="w-full rounded-md border border-cx-line-strong px-2.5 py-1.5 text-[14px]" aria-label="Your answer" />}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {section > 0 && <button type="button" className={`${btn} border border-cx-line-strong bg-cx-card text-cx-text`} onClick={() => setSection(section - 1)}>Previous section</button>}
          {section < secs.length - 1 && <button type="button" className={`${btn} border border-cx-line-strong bg-cx-card text-cx-text`} onClick={() => setSection(section + 1)}>Next section</button>}
        </div>
        <button type="button" className={`${btn} bg-cx-text text-white`} onClick={() => { if (window.confirm("Hand in the test now? You cannot change answers afterwards.")) void save(true); }}>Hand in</button>
      </div>
    </div>
  );
}
