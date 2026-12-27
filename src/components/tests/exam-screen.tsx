"use client";
// A test has the whole tab to itself (owner, 28 Dec 2026: a test always opens in a new tab and in full screen): no menus, no
// search, everything before and after the questions in the middle of the screen.
import { Icon, type IconName } from "@/ui/kit";

export function ExamScreen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="exam-screen">
      <h1>{title}</h1>
      <div className="exam-body">{children}</div>
    </div>
  );
}

/** Closes the test's own tab; the list is still open in the tab before it. Opened any other way, it goes to the list. */
export function BackToTests() {
  return <a href="/dashboard/tests" className="kc-btn kc-btn-ghost kc-btn-md" onClick={(e) => { if (window.opener && !window.opener.closed) { e.preventDefault(); window.close(); } }}>Back to tests</a>;
}

/** Something to do or know before a test opens, or after it is over. */
export function TestStep({ title, icon, problem, children, foot }: { title: string; icon?: React.ReactNode; problem?: string | null; children?: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <section className="exam-step">
      {icon}
      <h2>{title}</h2>
      {children}
      {problem && <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{problem}</p>}
      <div className="exam-step-end">{foot}<BackToTests /></div>
    </section>
  );
}

/** A few numbers side by side: 10 minutes, 5 questions, 20 marks. */
export function Counts({ items }: { items: [React.ReactNode, string][] }) {
  return <ul className="exam-counts">{items.map(([n, word]) => <li key={word}><b>{n}</b>{word}</li>)}</ul>;
}

export type TestAbout = { survey: boolean; practice: boolean; questions: number; minutes: number; total: number; passMarks: number | null; lateMinutes: number | null };

/** The first screen in the new tab. Browsers allow full screen only straight after a press, so the test starts from here. */
export function ReadyStep({ about, resume, code, setCode, needsCode, location, busy, problem, onStart }: {
  about: TestAbout; resume: boolean; code: string; setCode: (v: string) => void; needsCode: boolean; location: "off" | "record" | "inside"; busy: boolean; problem: string | null; onStart: () => void;
}) {
  const { survey, practice } = about, n = (x: number, w: string) => [x, x === 1 ? w : `${w}s`] as [number, string];
  const located = location !== "off" || !(survey || practice);
  const rules: [IconName, string][] = [
    ["clock", resume ? "The time has kept running. Your saved answers are here." : "The time starts when you press the button."],
    ...(!survey ? [["eye", "Stay in full screen until you submit."] as [IconName, string]] : []),
    ...(located ? [["info", location === "inside" ? "It opens only inside the exam area." : "Allow your location when asked."] as [IconName, string]] : []),
    ...(!survey ? [["phone", "Use one device for the whole test."] as [IconName, string]] : []),
    ...(about.lateMinutes != null && !resume ? [["lock", `Entry closes ${about.lateMinutes} minutes after opening.`] as [IconName, string]] : []),
  ];
  const ready = !busy && (!needsCode || !!code.trim());
  return (
    <TestStep title={survey ? "Ready for the survey?" : resume ? "Continue your test" : "Ready to start?"} problem={problem}
      foot={<button type="button" className="kc-btn kc-btn-go kc-btn-md" disabled={!ready} onClick={onStart}>{busy ? "Opening" : resume ? "Continue" : survey ? "Start the survey" : "Start the test"}</button>}>
      <Counts items={[n(about.minutes, "minute"), n(about.questions, "question"), ...(survey || practice ? [] : [n(Number(about.total), "mark"), ...(about.passMarks != null ? [[Number(about.passMarks), "to pass"] as [number, string]] : [])])]} />
      <ul className="exam-rules">{rules.map(([i, line]) => <li key={line}><Icon name={i} size={20} />{line}</li>)}</ul>
      {needsCode && <label className="exam-code">Access code from your teacher<input required autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && ready) onStart(); }} /></label>}
    </TestStep>
  );
}
