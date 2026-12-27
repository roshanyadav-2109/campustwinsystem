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
