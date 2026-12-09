"use client";
// The student's side of a proctored exam (no camera): what is recorded, said plainly before starting; full screen kept
// (leaving it is recorded and the answers are covered until the student returns); window switches, copy, paste and
// right-click recorded (copy/paste/right-click are blocked); the network is checked by the server every few minutes;
// warnings from the invigilator shown at once.
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "@/components/ui/hover-link";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { admitTest, signAnswerFile, saveAnswerFile, answerFileLink, type Rules } from "@/app/dashboard/tests/proctor-actions";
import { proctorEvent, isTakenOver, type ProctorInfo, type ProctorKind } from "@/components/proctor/live";

export const fullscreenOk = () => typeof document !== "undefined" && !!document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === "function";
const onFsChange = (f: () => void) => { document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); };
const noSub = () => () => { /* never changes */ };
export async function enterFullscreen(): Promise<boolean> {
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" }); return true; } catch { return false; }
}

/** What is recorded, before the exam starts (and the agreement, which the server logs). */
export function ProctorNotice({ rules, resume, needsCode, busy, error, onAgree }: { rules: Rules; resume: boolean; needsCode: boolean; busy: boolean; error: string | null; onAgree: (code: string) => void }) {
  const [agree, setAgree] = useState(resume);
  const [code, setCode] = useState("");
  const fsOk = useSyncExternalStore(noSub, fullscreenOk, () => true);
  const blocked = rules.fullscreen && !fsOk;
  return (
    <Card><CardBody className="space-y-3 text-[14px]">
      <p className="text-[16px] font-semibold text-ink-900">{resume ? "Continue your exam" : "Before you start: what this exam records"}</p>
      {!resume && <ul className="list-disc space-y-1 pl-5 text-ink-700">
        {rules.fullscreen && <li>The exam runs in <b>full screen</b>. Leaving full screen is recorded, and the questions are hidden until you return.</li>}
        <li>Switching to another tab, window or app, and the exam window losing focus, are recorded with the time.</li>
        <li>Copy, paste and right-click are blocked on the exam page; trying them is recorded.</li>
        <li>Your <b>network address</b> and the <b>device</b> you signed in on (its name, browser and system) are recorded{rules.ip_rules ? "; this exam can only be taken from the allowed network (for example the campus lab)" : ""}.</li>
        <li>The exam can be open on <b>one device at a time</b>. Opening it on a second device closes it on the first, and this is flagged.</li>
        <li>Your invigilator sees who is writing, these records and a score made from them, and can send you a warning, add time or end your attempt (with a reason).</li>
        <li>No camera, microphone or screen recording is used.</li>
        {rules.late_minutes != null && <li>Entry closes {rules.late_minutes} minutes after the exam opens.</li>}
        <li>The timer is kept by the server: answers are saved as you go, and the exam is submitted when time is up, even if you lose connection.</li>
      </ul>}
      {resume && <p className="text-ink-700">Your answers so far are saved and the timer has kept running.{rules.fullscreen ? " The exam goes back to full screen." : ""}</p>}
      {blocked && <p role="alert" className="rounded-sm border border-down bg-[#FDE7E9] px-3 py-2 text-[13px] text-down">This exam needs full screen, which this browser does not offer (iPhone and iPad browsers do not). Use a laptop, a desktop or an Android phone.</p>}
      {needsCode && <label className="flex items-center gap-2">Access code<Input required className="w-48" aria-label="Access code" value={code} onChange={(e) => setCode(e.target.value)} /></label>}
      {!resume && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I have read what is recorded and agree to take the exam on these terms.</label>}
      {error && <p role="alert" className="text-[13px] text-down">{error}</p>}
      <div className="flex gap-2">
        <Button disabled={busy || !agree || blocked || (needsCode && !code.trim())} onClick={() => onAgree(code)}>{busy ? "Checking your network and device…" : resume ? "Continue" : "Start the exam"}</Button>
        <Link href="/dashboard/tests" className="self-center text-[13px] text-[#2a5ee0] underline">Back</Link>
      </div>
    </CardBody></Card>);
}

/** Runs while a proctored attempt is open: records what the page sees and re-checks the network every few minutes. */
export function ProctorGuard({ testId, attempt, info, fullscreen, questionNo, onInfo, onLost, children }: { testId: number; attempt: number; info: ProctorInfo | null; fullscreen: boolean;
  questionNo: number; onInfo: (i: ProctorInfo) => void; onLost: (msg: string) => void; children: React.ReactNode }) {
  const inFs = useSyncExternalStore(onFsChange, () => !!document.fullscreenElement, () => true);
  const [netMsg, setNetMsg] = useState<string | null>(null);
  const [, start] = useTransition();
  const qRef = useRef(questionNo);
  useEffect(() => { qRef.current = questionNo; }, [questionNo]);
  const report = (kind: ProctorKind) => void proctorEvent(attempt, kind, qRef.current).then((r) => { if (r.ok) onInfo(r.info); else if (isTakenOver(r.error)) onLost(r.error); }, () => { /* offline: the server notes the silence */ });
  useEffect(() => {
    let offFs = () => { /* nothing to remove */ };
    if (fullscreen) {
      const onFs = () => report(document.fullscreenElement ? "fullscreen_enter" : "fullscreen_exit");
      document.addEventListener("fullscreenchange", onFs);
      offFs = () => document.removeEventListener("fullscreenchange", onFs);
    }
    const onBlur = () => report("blur");
    const onFocus = () => report("focus");
    const block = (kind: ProctorKind) => (e: Event) => { e.preventDefault(); report(kind); };
    const onCopy = block("copy"), onCut = block("copy"), onPaste = block("paste"), onMenu = block("contextmenu");
    window.addEventListener("blur", onBlur); window.addEventListener("focus", onFocus);
    document.addEventListener("copy", onCopy, true); document.addEventListener("cut", onCut, true); document.addEventListener("paste", onPaste, true); document.addEventListener("contextmenu", onMenu, true);
    // the server re-reads this computer's network every ~3 minutes (an exam limited to the campus network needs it)
    const readmit = () => start(async () => { const r = await admitTest(testId); setNetMsg(r.ok ? (r.data.allowed ? null : `This network (${r.data.ip ?? "unknown"}) is not allowed for this exam: answers are not saved until you are back on the allowed network.`) : r.error); });
    const h = setInterval(readmit, 170000);
    return () => {
      offFs();
      window.removeEventListener("blur", onBlur); window.removeEventListener("focus", onFocus);
      document.removeEventListener("copy", onCopy, true); document.removeEventListener("cut", onCut, true); document.removeEventListener("paste", onPaste, true); document.removeEventListener("contextmenu", onMenu, true);
      clearInterval(h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, fullscreen, testId]);
  const showWarn = !!info?.warn_text && !info.warn_seen;
  return (
    <>
      {showWarn && <div role="alert" className="sticky top-0 z-20 rounded-sm border border-down bg-[#FDE7E9] px-3 py-2 text-[14px] text-down">
        <b>Warning from your invigilator:</b> {info?.warn_text}
        <button type="button" className="ml-3 text-[13px] font-medium underline" onClick={() => report("warn_seen")}>I have read this</button></div>}
      {netMsg && <p role="alert" className="rounded-sm border border-[#B86E00] bg-[#FFF4CE] px-3 py-2 text-[13px] text-[#7A4A00]">{netMsg}</p>}
      {fullscreen && !inFs ? (
        <Card><CardBody className="space-y-2 text-[14px]">
          <p className="font-semibold text-ink-900">You left full screen</p>
          <p className="text-ink-700">This has been recorded. The questions stay hidden until you return to full screen; the timer keeps running.</p>
          <Button onClick={() => void enterFullscreen()}>Return to full screen</Button>
        </CardBody></Card>) : children}
    </>);
}

/** A file answer: a PDF or picture up to 10 MB, kept in the institution's private files. */
export function FileAnswer({ attempt, question, value, onSaved, disabled }: { attempt: number; question: number; value: unknown; onSaved: (v: unknown) => void; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const v = value as { name?: string; size?: number } | null | undefined;
  const upload = async (file: File) => {
    setBusy(true); setErr(null);
    try {
      const s = await signAnswerFile(attempt, question, file.type, file.size);
      if (!s.ok) { setErr(s.error); return; }
      const put = await fetch(s.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) { setErr("The file did not upload. Try again."); return; }
      const r = await saveAnswerFile(attempt, question, s.key, file.name);
      if (!r.ok) { setErr(r.error); return; }
      onSaved({ key: s.key, name: file.name, size: file.size, type: file.type });
    } catch { setErr("No connection: the file was not saved."); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-1 text-[13px]">
      {v?.name && <p>Saved: <b>{v.name}</b>{v.size ? ` (${Math.max(1, Math.round(v.size / 1024))} KB)` : ""}</p>}
      <label className={`inline-flex cursor-pointer items-center gap-1 rounded-sm border border-hair bg-white px-2.5 py-1 font-medium text-[#2a5ee0] ${disabled || busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy ? "Uploading…" : v?.name ? "Replace the file" : "Upload a file (PDF or picture, up to 10 MB)"}
        <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" aria-label="Answer file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} /></label>
      {err && <p role="alert" className="text-down">{err}</p>}
    </div>);
}

/** Opens an answer file (teacher marking, or the student's own) through a short-lived private link. */
export function AnswerFileLink({ attempt, question, name }: { attempt: number; question: number; name?: string }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" disabled={busy} className="text-[#2a5ee0] hover:underline" onClick={async () => { setBusy(true); const u = await answerFileLink(attempt, question); setBusy(false); if (u) window.open(u, "_blank", "noopener"); }}>
    {busy ? "Opening…" : `Open ${name ?? "the file"}`}</button>;
}
