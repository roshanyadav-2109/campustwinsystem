"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/hover-link";
import { Input, Select, Textarea } from "@/components/ui/field";
import { liveSave, livePing, liveLeave, liveNext } from "@/lib/test-live";
import { setExamRoom } from "@/lib/exam-room";
import { ProctorNotice, ProctorGuard, FileAnswer } from "@/components/proctor/proctor";
import { proctorPing, isTakenOver, type ProctorInfo } from "@/components/proctor/live";
import { ReadyStep, TestStep, type TestAbout } from "@/components/tests/exam-screen";
import { enterFullscreen, fullscreenOk, leaveFullscreen, useInFullscreen } from "@/lib/full-screen";
import { ConfirmDialog, Icon as AlertIcon, Sign } from "@/ui/kit";
import type { Rules } from "@/app/dashboard/tests/proctor-actions";
import { startTest, submitTest, testAdvance, type Started, type TakeQ, type Where } from "@/app/dashboard/tests/actions";

type Msg = { ok: boolean; text: string } | null;

// The student takes the test: the server keeps the time; each answer is saved as it is chosen.
// the device's location (null when refused or not available in time)
const getPos = () => new Promise<Where>((res) => {
  if (typeof navigator === "undefined" || !navigator.geolocation) { res(null); return; }
  setTimeout(() => res(null), 20000);
  navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => res(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
});

export function TakeTest({ about, testId, needsCode = false, location = "off", rules, resume = false, survey = false, practice = false }: { /** 1142: no location asked, and the answers can be seen at once */ practice?: boolean; about: TestAbout; testId: number; needsCode?: boolean; location?: "off" | "record" | "inside"; rules?: Rules | null; resume?: boolean; survey?: boolean }) {
  // 0820: every test needs the device's precise location (surveys only when the survey asks for it)
  const useLoc = !(survey || practice) || location !== "off";
  // a proctored test (or one limited to allowed networks): the server checks the network and device first; a proctored
  // test first says what is recorded and asks for agreement
  const proctored = !!rules && (rules.proctor || rules.ip_rules);
  const [gate, setGate] = useState(!!rules?.proctor);
  const [pinfo, setPinfo] = useState<ProctorInfo | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [other, setOther] = useState(false);              // the attempt is open on another device: refused here
  const [t, setT] = useState<Started | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [askCode, setAskCode] = useState(needsCode);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [left, setLeft] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState<{ score: number | null; to_mark: number; held?: boolean; ended?: string | null; flags?: boolean } | null>(null);
  const [cur, setCur] = useState(0);
  const [floor, setFloor] = useState(0);                     // with no going back: the first question still open
  const [review, setReview] = useState<Set<number>>(new Set());
  const [leaves, setLeaves] = useState(0);
  const [pending, start] = useTransition();
  const inFs = useInFullscreen();
  const [filled, setFilled] = useState(false);              // the browser did go full screen: from then on the questions show only there
  const goFull = async () => { if (!survey && fullscreenOk() && await enterFullscreen()) setFilled(true); };
  useEffect(() => { if (done || lost) void leaveFullscreen(); }, [done, lost]);
  const [ask, setAsk] = useState<{ title: string; text: string; yes: string; keep: string; then: () => void } | null>(null);   // the question before submitting or moving on
  const submitted = useRef(false);
  const skew = useRef(0);                                  // server time minus this device's time
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const inflight = useRef(new Set<Promise<unknown>>());
  const latest = useRef(new Map<number, unknown>());
  // which answers the server has confirmed: only these count as answered. An answer that failed to save is listed and retried.
  const [saved, setSaved] = useState<Set<number>>(new Set());
  const [failedIds, setFailedIds] = useState<Set<number>>(new Set());
  const failedRef = useRef(new Set<number>());
  const ver = useRef(new Map<number, number>());
  const tries = useRef(new Map<number, number>());
  const pos = useRef<Where>(null);
  const [needLoc, setNeedLoc] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; setExamRoom(false); }; }, []);
  const open = (c?: string, ack = false) => start(async () => {
    if (useLoc) pos.current = (await getPos()) ?? pos.current;
    if (!(survey || practice) && !pos.current) { setNeedLoc(true); setErr("Allow location to start this test."); return; }
    let r = await startTest(testId, c, pos.current, { ack });
    // 0845: a room exam's start waiting for its turn: asked again quietly, still showing "Opening the test…" (no message)
    while (!r.ok && "busy" in r && alive.current) {
      await new Promise((ok) => setTimeout(ok, 1000 + Math.floor(Math.random() * 2000)));
      r = await startTest(testId, c, pos.current, { ack });
    }
    if (!r.ok) {
      if ("otherDevice" in r) { setOther(true); setErr(r.error); return; }
      if ("needLocation" in r) { setNeedLoc(true); setErr(r.error); return; }
      if ("needAdmit" in r) { setErr(r.error); return; }
      if ("busy" in r) return;   // the page was closed while waiting for its turn
      if (/access code/i.test(r.error)) { setAskCode(true); setErr(c ? r.error : null); } else setErr(r.error);
      return;
    }
    setNeedLoc(false); setOther(false);
    skew.current = new Date(r.data.now ?? Date.now()).getTime() - Date.now();
    setAnswers(r.data.answers ?? {}); setSaved(new Set(Object.keys(r.data.answers ?? {}).map(Number))); setLeaves(r.data.leaves ?? 0); setAskCode(false); setErr(null);
    const p = Math.max(0, (r.data.pos ?? 1) - 1); setCur(r.data.one_per_page ? p : 0); setFloor(r.data.no_back ? p : 0);
    try { setReview(new Set(JSON.parse(localStorage.getItem(`ct-review-${r.data.attempt}`) ?? "[]") as number[])); } catch { /* none kept */ }
    setExamRoom(!!r.data.room);
    setT(r.data); setGate(false); setPinfo(r.data.proctor ?? null);
  });
  // what the server says about the attempt: warnings, more time, ended by the invigilator, auto-submitted
  const onInfo = (info: ProctorInfo) => {
    setPinfo((old) => ({ ...(old ?? {}), ...info }));
    if (info.inside !== undefined) setWhere(info);
    if (info.deadline) setT((x) => (x && x.deadline !== info.deadline ? { ...x, deadline: info.deadline! } : x));
    if (info.submitted && !submitted.current) { submitted.current = true; setDone({ score: null, to_mark: 0, held: true, ended: info.ended ? info.end_reason ?? "" : null, flags: !!info.flags_end }); }
  };
  const attempt = t?.attempt ?? 0;
  const send = (qid: number, v: unknown): Promise<boolean> => {
    latest.current.set(qid, v);
    const n = (ver.current.get(qid) ?? 0) + 1; ver.current.set(qid, n);
    const ok = () => { if (ver.current.get(qid) !== n) return; tries.current.delete(qid); failedRef.current.delete(qid); setFailedIds(new Set(failedRef.current)); if (!failedRef.current.size) setMsg((m) => (m && !m.ok ? null : m)); setSaved((s) => new Set(s).add(qid)); };
    const bad = (taken: boolean) => {
      if (ver.current.get(qid) !== n) return;   // a newer answer for this question is on its way
      failedRef.current.add(qid); setFailedIds(new Set(failedRef.current));
      if (taken) return;
      const k = tries.current.get(qid) ?? 0; tries.current.set(qid, k + 1);
      setTimeout(() => { if (!submitted.current && ver.current.get(qid) === n && failedRef.current.has(qid)) void send(qid, v); }, Math.min(3000 * 2 ** k, 20000));
    };
    const pr: Promise<boolean> = liveSave(attempt, qid, v, () => ver.current.get(qid) === n).then((r) => { if (r.ok) ok(); else { bad(isTakenOver(r.error)); if (isTakenOver(r.error)) setLost(r.error); setMsg({ ok: false, text: /fetch|network|load failed/i.test(r.error) ? "No connection: the answer is not saved yet. We keep trying." : r.error }); } return r.ok; },
      () => { bad(false); setMsg({ ok: false, text: "No connection: the answer was not saved. Try again." }); return false; });
    inflight.current.add(pr); void pr.finally(() => inflight.current.delete(pr)); return pr;
  };
  const flush = async (): Promise<boolean> => {
    for (const [qid, h] of timers.current) { clearTimeout(h); send(qid, latest.current.get(qid)); }
    timers.current.clear();
    const rs = await Promise.all([...inflight.current] as Promise<boolean>[]);
    return rs.every(Boolean);
  };
  const submit = () => {
    if (submitted.current || !attempt) return;
    submitted.current = true;
    start(async () => {
      try { await flush(); const r = await submitTest(attempt); if (r.ok) setDone(r.data); else { submitted.current = false; setMsg({ ok: false, text: r.error }); } }
      catch { submitted.current = false; setMsg({ ok: false, text: "No connection: not submitted yet. Try again." }); }
    });
  };
  useEffect(() => {
    if (!t) return;
    const end = new Date(t.deadline).getTime();
    const tick = () => { const s = Math.max(0, Math.round((end - (Date.now() + skew.current)) / 1000)); setLeft(s); if (s <= 5 && timers.current.size) void flush(); if (s === 0) submit(); };
    tick(); const h = setInterval(tick, 1000); return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  useEffect(() => {
    if (!attempt || done || !useLoc || typeof navigator === "undefined" || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition((p) => { pos.current = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; }, () => { /* keeps the last */ }, { enableHighAccuracy: true, maximumAge: 20000 });
    return () => navigator.geolocation.clearWatch(w);
  }, [attempt, done, useLoc]);
  const curRef = useRef(0);
  useEffect(() => { curRef.current = cur; }, [cur]);
  const [where, setWhere] = useState<{ inside?: boolean | null; dist?: number | null; zone?: string | null } | null>(null);
  useEffect(() => {
    if (!attempt || done) return;
    const beat = () => {
      if (submitted.current) return;
      // every test: the check-in carries the device's latest location, and tells this page if the attempt moved to another device
      void proctorPing(attempt, curRef.current + 1, document.visibilityState !== "hidden", pos.current).then((r) => { if (r.ok) onInfo(r.info); else if (isTakenOver(r.error)) setLost(r.error); }, () => { /* offline */ });
    };
    beat(); const h = setInterval(beat, 50000 + Math.floor(Math.random() * 20000));
    const onShow = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(h); document.removeEventListener("visibilitychange", onShow); };
  }, [attempt, done]);
  const lastCur = useRef<number | null>(null);
  useEffect(() => { if (attempt && !done && !submitted.current && lastCur.current !== null && lastCur.current !== cur) void livePing(attempt, cur + 1, true, pos.current); lastCur.current = cur; }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  // leaving the page (another tab or app) is counted; past the teacher's limit the test is submitted
  useEffect(() => {
    if (!attempt || done) return;
    const onHide = () => {
      if (document.visibilityState !== "hidden" || submitted.current) return;
      // typed answers are saved first, so a submit on the limit keeps them
      void flush().catch(() => false).then(() => liveLeave(attempt)).then((r) => {
        if (!r.ok) return;
        setLeaves(r.data.leaves);
        if (r.data.submitted) { submitted.current = true; void submitTest(attempt).then((x) => { if (x.ok) setDone(x.data); }, () => setMsg({ ok: false, text: "The test was submitted. Reload to see the score." })); }
      });
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flush reads refs and the attempt
  }, [attempt, done]);
  const unsave = (qid: number) => setSaved((s) => { if (!s.has(qid)) return s; const n = new Set(s); n.delete(qid); return n; });
  const put = (qid: number, v: unknown) => { setAnswers((a) => ({ ...a, [qid]: v })); unsave(qid); void send(qid, v); };
  // typed answers: saved shortly after typing stops (and flushed before moving on or submitting)
  const type = (qid: number, v: unknown) => { setAnswers((a) => ({ ...a, [qid]: v })); unsave(qid); latest.current.set(qid, v); const old = timers.current.get(qid); if (old) clearTimeout(old); timers.current.set(qid, setTimeout(() => { timers.current.delete(qid); send(qid, v); }, 800)); };
  const has = (qid: number) => { const v = answers[qid]; return v != null && v !== "" && !(Array.isArray(v) && (v.length === 0 || v.some((x) => x === null))); };
  const flag = (qid: number) => { const n = new Set(review); if (n.has(qid)) n.delete(qid); else n.add(qid); setReview(n); try { localStorage.setItem(`ct-review-${attempt}`, JSON.stringify([...n])); } catch { /* fine */ } };
  const go = (i: number) => start(async () => {
    if (!t) return;
    const saved = await flush();
    if (t.no_back) {
      // one question further at a time; the server then hands out the next question
      if (!saved) return;
      const n = await liveNext(attempt); if (!n.ok) { setMsg({ ok: false, text: n.error }); return; }
      setT({ ...t, questions: n.questions, pos: n.pos }); setFloor(n.pos - 1); setCur(n.pos - 1); return;
    }
    if (t.one_per_page) void testAdvance(attempt, i + 1);   // to come back to the furthest question after a reload
    setCur(i);
    if (!t.one_per_page) document.getElementById(`q-${t.questions[i].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  const again = <Button className="kc-btn-again" variant="subtle" disabled={pending} onClick={() => { void goFull(); open(code || undefined); }}>{pending ? "Checking" : "Try again"}</Button>;
  if (other && !t) return (
    <TestStep title="This test is already open on another device" foot={again}><p>Ask your teacher to move the test to this device, then try again.</p></TestStep>);
  if (needLoc && !t) return (
    <TestStep title="Allow location to start this test" problem={err === "Allow location to start this test." ? null : err} foot={again}><p>Allow location for this site in your browser, turn on location on your phone, then try again.</p></TestStep>);
  if (lost) return (
    <TestStep title="This exam is now open on another device"><p>It closed here because you opened it on another device. Your invigilator is told. Continue on the last device.</p></TestStep>);
  if (gate && !t && rules) return <ProctorNotice rules={rules} resume={resume} needsCode={needsCode && !resume} busy={pending} error={err}
    onAgree={(c) => { void goFull(); setCode(c); open(c || undefined, true); }} />;
  if (!t) return <ReadyStep about={about} resume={resume} code={code} setCode={setCode} needsCode={askCode} location={location} busy={pending} problem={err} onStart={() => { void goFull(); open(code.trim() || undefined); }} />;
  if (done) return (
    <TestStep title="Submitted" icon={<Sign kind="ok" size={56} />} foot={practice ? <Link href={`?review=${t.attempt}`} className="kc-btn kc-btn-primary kc-btn-md">See the right answers</Link> : undefined}>
      {t.done_message && <p>{t.done_message}</p>}
      {done.ended != null && <p>Your invigilator ended this attempt{done.ended ? `: ${done.ended}` : ""}. Your answers up to then are kept.</p>}
      {done.flags && <p>The exam was submitted automatically because of activity during it. Your answers so far are kept.</p>}
      {(t as { kind?: string }).kind !== "survey" && !(practice && done.score == null) && (done.score == null || done.held
        ? <p>Your answers are saved. The results are shown when your {rules?.exam ? "examinations department" : "teacher"} releases them.</p>
        : <><p className="big-score">{Number(done.score)}<small> / {Number(t.total)}</small></p>{!!done.to_mark && <p>{`${done.to_mark} written answer${done.to_mark === 1 ? " is" : "s are"} still to be marked by the teacher.`}</p>}</>)}
    </TestStep>);

  const qsAll = t.questions;
  const count = t.count ?? qsAll.length;
  const answered = qsAll.filter((q) => has(q.id) && saved.has(q.id)).length;
  const saving = qsAll.filter((q) => has(q.id) && !saved.has(q.id) && !failedIds.has(q.id)).length;
  const failedNos = qsAll.map((q, k) => (failedIds.has(q.id) ? k + 1 : 0)).filter(Boolean);
  const retryNow = () => { for (const qid of [...failedRef.current]) void send(qid, latest.current.get(qid)); };
  const missing = qsAll.filter((q) => q.required && !has(q.id));
  const shown = t.one_per_page ? [qsAll[cur]] : qsAll;
  const askSubmit = async () => {
    if (failedRef.current.size) { retryNow(); await flush(); }
    else if (timers.current.size || inflight.current.size) await flush();
    const notSaved = failedRef.current.size;
    const unanswered = count - qsAll.filter((q) => has(q.id)).length;   // chosen, not "saved so far": the saves above have only just finished
    if (notSaved) { setAsk({ title: `Submit without ${notSaved === 1 ? "1 answer" : `${notSaved} answers`}?`, yes: "Submit anyway", keep: "Go back", then: submit,
      text: `${notSaved} answer${notSaved === 1 ? " is" : "s are"} not saved (question${notSaved === 1 ? "" : "s"} ${qsAll.filter((q) => failedRef.current.has(q.id)).map((q) => qsAll.indexOf(q) + 1).join(", ")}). If you submit now ${notSaved === 1 ? "it" : "they"} will be lost.` }); return; }
    if (missing.length) { setMsg({ ok: false, text: `Answer the required question${missing.length === 1 ? "" : "s"} (marked *) first: ${missing.map((q) => qsAll.indexOf(q) + 1).join(", ")}.` }); return; }
    setAsk({ title: isSurvey ? "Submit the survey?" : "Submit the test?", yes: "Submit", keep: "Go back", then: submit,
      text: `${unanswered ? `${unanswered} question${unanswered === 1 ? " is" : "s are"} not answered. ` : ""}You can't change answers afterwards.` });
  };
  const isSurvey = (t as { kind?: string }).kind === "survey";
  const warn = (text: React.ReactNode) => <p role="alert" className="kc-warn"><AlertIcon name="warning-circle" size={18} /><span>{text}</span></p>;
  // the time and the question numbers stay in view: beside the questions on a computer, above them on a phone
  const outside = !survey && filled && !inFs && !rules?.fullscreen;   // a proctored test with the full screen rule has its own cover, and records it
  const body = outside ? (
    <TestStep title="Return to full screen" foot={<Button className="kc-btn-go" variant="subtle" onClick={() => void enterFullscreen()}>Return to the test</Button>}><p>Your answers are safe. The time keeps running.</p></TestStep>
  ) : (
    <div className="grid items-start gap-4 text-[15px] lg:grid-cols-[minmax(0,820px)_280px] lg:gap-8" onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <aside className="sticky top-0 z-10 rounded-lg bg-panel p-4 lg:order-2 lg:top-[calc(var(--ct-top,60px)+16px)] lg:p-5" aria-label="Time and questions">
        <div className="flex items-baseline justify-between gap-3 lg:block">
          <p><span className="lg:block">Time left </span><b className={`text-[20px] tabular lg:text-[30px] ${left < 60 ? "text-down" : ""}`} aria-live="off">{Math.floor(left / 3600) ? `${Math.floor(left / 3600)}:` : ""}{String(Math.floor((left % 3600) / 60)).padStart(Math.floor(left / 3600) ? 2 : 1, "0")}:{String(left % 60).padStart(2, "0")}</b></p>
          <p className="lg:mt-2">{answered}/{count} saved{saving ? `, saving ${saving}` : ""}</p>
        </div>
        <div className="mt-3 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto lg:mt-4 lg:max-h-[40vh]" role="navigation" aria-label="Question palette">{Array.from({ length: count }, (_, i) => {
          const q = qsAll[i]; const on = !!q && has(q.id) && saved.has(q.id); const rv = !!q && review.has(q.id);
          return (
            <button key={i} type="button" disabled={pending || !q || t.no_back} onClick={() => go(i)} aria-label={`Question ${i + 1}${on ? ", answered" : ""}${rv ? ", marked for review" : ""}`} aria-current={t.one_per_page && i === cur ? "step" : undefined}
              className={`relative h-9 w-9 rounded-md text-[14px] tabular ${on ? "bg-[var(--k-on)] font-semibold" : "bg-white"} ${t.one_per_page && i === cur ? "outline-2 -outline-offset-2 outline-ink-900" : ""} ${t.no_back && i < floor ? "opacity-50" : ""}`}>
              {i + 1}{rv && <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[var(--k-alert)]" />}</button>);
        })}</div>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]"><span className="inline-flex items-center gap-1.5"><i aria-hidden className="h-3 w-3 rounded-sm bg-[var(--k-on)]" />Answered</span><span className="inline-flex items-center gap-1.5"><i aria-hidden className="h-2 w-2 rounded-full bg-[var(--k-alert)]" />To review</span>{t.no_back && <span>Earlier questions stay closed</span>}</p>
      </aside>
      <div className="min-w-0 space-y-4">
        {where && where.inside === false && warn(<>You seem to be outside the exam area{where.zone ? `, ${where.zone}` : ""}{where.dist ? `, about ${where.dist} m away` : ""}. Your teacher can see this.</>)}
        {leaves > 0 && warn(<>You left the test page {leaves} time{leaves === 1 ? "" : "s"}{t.max_leaves ? `; after ${t.max_leaves} the test is submitted` : ""}. Your teacher can see this.</>)}
        {t.instructions && (cur === 0 || !t.one_per_page) && <p>{t.instructions}</p>}
        {failedNos.length > 0 && warn(<>Not saved yet: question{failedNos.length === 1 ? "" : "s"} {failedNos.join(", ")}. Slow connection; we keep trying. Don&apos;t submit until this goes away. <button type="button" className="underline underline-offset-[3px]" onClick={retryNow}>Try again now</button></>)}
        {msg && (msg.ok ? <p role="status">{msg.text}</p> : warn(msg.text))}
        {shown.map((x) => { const i = qsAll.indexOf(x); return (
          <div key={x.id} id={`q-${x.id}`} className="scroll-mt-40 space-y-3 lg:scroll-mt-24">
            {x.section_title && <div className="pt-3"><h2 className="text-[18px] font-semibold">{x.section_title}</h2>{x.section_note && <p className="mt-1">{x.section_note}</p>}</div>}
            <section className="space-y-4 rounded-lg bg-panel p-5" aria-label={`Question ${i + 1}`}>
              <div className="flex items-start justify-between gap-4">
                <p className="select-none text-[16px] font-semibold">{i + 1}. {x.prompt}{x.required && <span className="text-down" aria-label="required"> *</span>}</p>
                {!isSurvey && <span className="shrink-0">{Number(x.marks)} mark{Number(x.marks) === 1 ? "" : "s"}{Number(x.negative) ? `, minus ${Number(x.negative)} if wrong` : ""}</span>}
              </div>
              {x.hint && <p>{x.hint}</p>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {x.image_url && <img src={x.image_url} alt={`Picture for question ${i + 1}`} className="max-h-72 rounded-lg" draggable={false} />}
              <Answer q={x} i={i} value={answers[x.id]} put={put} type={type} attempt={attempt} set={(id, v) => { setAnswers((a) => ({ ...a, [id]: v })); setSaved((s) => new Set(s).add(id)); }} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="kc-btn kc-btn-ghost kc-btn-sm" aria-pressed={review.has(x.id)} onClick={() => flag(x.id)}>{review.has(x.id) ? "Remove from review" : "Mark for review"}</button>
                {has(x.id) && !["short", "long", "file", "text", "number"].includes(x.kind) && <button type="button" className="kc-btn kc-btn-ghost kc-btn-sm" onClick={() => put(x.id, null)}>Clear my answer</button>}
              </div>
            </section>
          </div>); })}
        <div className="flex flex-wrap justify-center gap-3 pt-4">
          {t.one_per_page && cur > 0 && !t.no_back && <Button variant="subtle" disabled={pending} onClick={() => go(cur - 1)}>Previous</Button>}
          {t.one_per_page && cur < count - 1 && <Button variant="subtle" disabled={pending} onClick={() => {
            const q = qsAll[cur];
            if (q?.required && !has(q.id)) { setMsg({ ok: false, text: "This question is required: answer it to move on." }); return; }
            if (t.no_back) { setAsk({ title: "Move on?", text: "You cannot come back to this question.", yes: "Move on", keep: "Stay here", then: () => go(cur + 1) }); return; }
            go(cur + 1);
          }}>Next</Button>}
          {(!t.one_per_page || cur === count - 1 || !t.no_back) && <Button variant="subtle" className="kc-btn-go" disabled={pending} onClick={askSubmit}>{isSurvey ? "Submit the survey" : "Submit the test"}</Button>}
        </div>
      </div>
      <ConfirmDialog open={!!ask} onClose={() => setAsk(null)} title={ask?.title ?? ""} confirm={ask?.yes ?? ""} keep={ask?.keep} onConfirm={() => { const yes = ask?.then; setAsk(null); yes?.(); }}>{ask?.text}</ConfirmDialog>
    </div>
  );
  return proctored ? <ProctorGuard testId={testId} attempt={attempt} info={pinfo} fullscreen={!!rules?.fullscreen} questionNo={cur + 1} onInfo={onInfo} onLost={setLost}>{body}</ProctorGuard> : body;
}

// one question's answer input, by kind; choices in the order this student was given
function Answer({ q, i, value, put, type, attempt, set }: { q: TakeQ; i: number; value: unknown; put: (id: number, v: unknown) => void; type: (id: number, v: unknown) => void; attempt: number; set: (id: number, v: unknown) => void }) {
  if (q.kind === "long") return <Textarea rows={12} maxLength={30000} aria-label={`Answer to question ${i + 1}`} placeholder="Your answer" defaultValue={(value as string) ?? ""} onChange={(e) => type(q.id, e.target.value)} />;
  if (q.kind === "file") return <FileAnswer attempt={attempt} question={q.id} value={value} onSaved={(v) => set(q.id, v)} />;
  const order = q.order ?? q.options.map((_, k) => k);
  if (q.kind === "single") return <div className="space-y-1">{order.map((k) => <label key={k} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-[var(--k-sec2)] has-[:checked]:bg-[var(--k-on)]"><input type="radio" name={`q${q.id}`} checked={value === k} onChange={() => put(q.id, k)} />{q.options[k]}</label>)}</div>;
  if (q.kind === "multi") { const cur = (value as number[] | undefined) ?? []; return <div className="space-y-1">{order.map((k) => <label key={k} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-[var(--k-sec2)] has-[:checked]:bg-[var(--k-on)]"><input type="checkbox" checked={cur.includes(k)} onChange={(e) => put(q.id, e.target.checked ? [...cur, k] : cur.filter((y) => y !== k))} />{q.options[k]}</label>)}</div>; }
  if (q.kind === "dropdown") return <Select className="w-72" aria-label={`Answer to question ${i + 1}`} value={value == null ? "" : String(value)} onChange={(e) => put(q.id, e.target.value === "" ? null : Number(e.target.value))}><option value="">Choose</option>{order.map((k) => <option key={k} value={k}>{q.options[k]}</option>)}</Select>;
  if (q.kind === "scale") {
    const lo = q.config?.min ?? 1, hi = q.config?.max ?? 5;
    return (<div className="flex flex-wrap items-end gap-3">{q.config?.low && <span className="text-[13px]">{q.config.low}</span>}
      {Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((v) => (
        <label key={v} className="flex flex-col items-center gap-1.5 text-[14px]"><span className="tabular">{v}</span><input type="radio" name={`q${q.id}`} aria-label={`${v}`} checked={value === v} onChange={() => put(q.id, v)} /></label>))}
      {q.config?.high && <span className="text-[13px]">{q.config.high}</span>}</div>);
  }
  if (q.kind === "grid") {
    const cur = (value as (number | null)[] | undefined) ?? (q.config?.rows ?? []).map(() => null);
    return (<div className="overflow-x-auto"><table className="text-[14px]"><thead><tr><th />{q.options.map((o, c) => <th key={c} className="px-3 pb-2 text-[13px] font-semibold">{o}</th>)}</tr></thead>
      <tbody>{(q.config?.rows ?? []).map((row, r) => (
        <tr key={r} className="hover:bg-[var(--k-sec2)]"><td className="py-2.5 pr-4">{row}</td>{q.options.map((o, c) => (
          <td key={c} className="px-3 text-center"><input type="radio" name={`q${q.id}-${r}`} aria-label={`${row}: ${o}`} checked={cur[r] === c} onChange={() => { const n = [...cur]; n[r] = c; put(q.id, n); }} /></td>))}</tr>))}</tbody></table></div>);
  }
  if (q.kind === "truefalse") return <div className="space-y-1">{["True", "False"].map((o) => <label key={o} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-[var(--k-sec2)] has-[:checked]:bg-[var(--k-on)]"><input type="radio" name={`q${q.id}`} checked={value === (o === "True")} onChange={() => put(q.id, o === "True")} />{o}</label>)}</div>;
  if (q.kind === "number") return <Input className="w-40" inputMode="decimal" aria-label={`Answer to question ${i + 1}`} defaultValue={value != null ? String(value) : ""} onChange={(e) => { const v = e.target.value.trim(); type(q.id, v === "" || !Number.isFinite(Number(v)) ? null : Number(v)); }} />;
  if (q.kind === "text") return <Input className="w-full max-w-md" maxLength={300} aria-label={`Answer to question ${i + 1}`} placeholder="Your answer" defaultValue={(value as string) ?? ""} onChange={(e) => type(q.id, e.target.value)} />;
  return <Textarea rows={5} aria-label={`Answer to question ${i + 1}`} placeholder="Your answer" defaultValue={(value as string) ?? ""} onChange={(e) => type(q.id, e.target.value)} />;
}

// One student's answers for the teacher, with marking of written answers. The student's own review is StudentReview.
