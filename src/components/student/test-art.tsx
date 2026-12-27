// Line drawings beside a test (owner, 28 Dec 2026: line art as a supporting icon). One drawing for one kind, black line with one
// blue detail, no box behind it. Decorative: the words beside it say the same.
const ART = {
  // a question paper with a pencil
  test: <><path d="M38 27V11a4 4 0 0 0-4-4H13a4 4 0 0 0-4 4v33a4 4 0 0 0 4 4h12" /><path d="M16 17h15M16 25h11M16 33h6" /><path className="hue" d="m29.500 41.500 14.300-14.300a3.400 3.400 0 0 1 4.800 4.800L34.300 46.300 28 48l1.500-6.500ZM41 30l4.800 4.800" /></>,
  // a target with the arrow in it: try, and try again
  practice: <><path d="M46.300 22.500A20 20 0 1 1 33.500 9.700" /><path d="M36.700 25.500A10.500 10.500 0 1 1 30.500 19.300" /><path className="hue" d="M27 29 44 12M38.500 17.500V10l7-6v6.500H52l-6 7h-7.500Z" /></>,
  // a list with ticks
  survey: <><path d="M20 10h-7a4 4 0 0 0-4 4v30a4 4 0 0 0 4 4h30a4 4 0 0 0 4-4V14a4 4 0 0 0-4-4h-7" /><path d="M22 6h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H22a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM29 25h11M29 37h11" /><path className="hue" d="m15 25 3 3 5-6M15 37l3 3 5-6" /></>,
  // a hand-held answer with waves: everyone answers at once
  live: <><path d="M21 8h14a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H21a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4ZM26 42h4" /><path className="hue" d="m22.500 26 4 4 7.500-9" /><path d="M11 19a14 14 0 0 0 0 18M6 14.500a21 21 0 0 0 0 27M45 19a14 14 0 0 1 0 18M50 14.500a21 21 0 0 1 0 27" /></>,
};
export type TestArtKind = keyof typeof ART;
export function TestArt({ kind }: { kind: TestArtKind }) {
  return <svg className="test-art" viewBox="0 0 56 56" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{ART[kind]}</svg>;
}

// ---------------------------------------------------------------- facts as small pictures (owner, 28 Dec 2026: numbers must not be plain typed words)
const box = { className: "fact-art", viewBox: "0 0 40 40", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: "false" } as const;
/** A clock face with the test's own minutes filled in; an hour or more fills it. */
function Dial({ minutes }: { minutes: number }) {
  const part = Math.min(1, Math.max(0.04, minutes / 60)), a = part * 2 * Math.PI, x = 20 + 11 * Math.sin(a), y = 20 - 11 * Math.cos(a);
  return (
    <svg {...box}>
      <circle cx="20" cy="20" r="16" />
      {part === 1 ? <circle cx="20" cy="20" r="11" className="hue-fill" /> : <path className="hue-fill" d={`M20 20V9A11 11 0 ${part > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`} />}
    </svg>
  );
}
/** A calendar page with the day itself on it. */
function Day({ at }: { at: string }) {
  return (
    <svg {...box}>
      <path d="M9 7h22a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4Z" /><path className="hue" d="M5 14.500h30M13 4v6M27 4v6" />
      <text x="20" y="29.500" textAnchor="middle" fontSize="12.500" fontWeight="700" fill="currentColor" stroke="none">{new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric" })}</text>
    </svg>
  );
}
const PIC = {
  questions: <svg {...box}><path d="M9 5h22a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Z" /><path className="hue" d="M15.500 15.500a4.500 4.500 0 1 1 6.700 3.900c-1.400.8-2.200 1.700-2.200 3.400M20 27.500v.1" /></svg>,
  marks: <svg {...box}><circle cx="20" cy="15.500" r="11" /><path d="m13.500 25-2.500 11 9-4.500 9 4.500-2.500-11" /><path className="hue" d="m15.500 15.500 3.200 3.200 5.800-6.400" /></svg>,
  pass: <svg {...box}><path d="M10 36V5M10 7h20l-5 7 5 7H10" /><path className="hue" d="M5 36h10" /></svg>,
  tries: <svg {...box}><path d="M34 20a14 14 0 1 1-4.500-10.300" /><path className="hue" d="M34 5v7h-7" /></svg>,
  entry: <svg {...box}><path d="M9 35V8a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v27M4 35h32" /><path className="hue" d="M25 19.500v3" /></svg>,
};
export type Fact = { pic: keyof typeof PIC | { minutes: number } | { day: string }; big: React.ReactNode; small: string; soon?: boolean };
/** Picture, large number, one small word under it. */
export function TestFacts({ facts }: { facts: Fact[] }) {
  return <ul className="facts">{facts.map((f) => <li key={f.small}>{typeof f.pic === "string" ? PIC[f.pic] : "minutes" in f.pic ? <Dial minutes={f.pic.minutes} /> : <Day at={f.pic.day} />}<span><b data-soon={f.soon ? "" : undefined}>{f.big}</b>{f.small}</span></li>)}</ul>;
}
