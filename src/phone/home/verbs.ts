// What the button beside a waiting thing says, and what is counted (owner, 31 Dec 2026: a button with its verb on every row, never only an arrow).
const WORDS: Record<string, [act: string, what: string]> = {
  // student
  late: ["Submit", "tasks"], due: ["Submit", "tasks"], pay: ["Pay", ""], minimum: ["View", "courses"],
  // teacher
  att: ["Take", ""], hw: ["Check", "answers"], scripts: ["Mark", "scripts"], board: ["Answer", "questions"], leave: ["Decide", "requests"], risk: ["View", "students"], fees: ["View", "students"],
  // principal and office
  attendance: ["View", "sections"], enquiries: ["Call", "enquiries"], overdue: ["View", "bills"], letters: ["Open", "letters"], staffLeave: ["Decide", "requests"], desk: ["Open", "requests"],
  help: ["View", "students"], discipline: ["View", "incidents"], short: ["View", "students"], over: ["View", "teachers"],
  // head of department
  cia: ["Sign off", "courses"], choices: ["Approve", "students"], relax: ["Decide", "requests"],
  // front office
  v: ["View", "today"], id: ["Print", "cards"], c: ["View", "given"], b: ["Track", ""],
};
const one = (n: string, what: string) => (n === "1" ? what.replace(/ies$/, "y").replace(/s$/, "") : what);
export function words(key: string, value: unknown): { act: string; line: string | null } {
  const v = value == null ? "" : String(value);
  if (/ marks$/.test(v)) return { act: "Enter", line: `${v} left` };
  if (v === "Returned") return { act: "Correct", line: v };
  const [act, what] = WORDS[key] ?? ["View", "waiting"];
  return { act, line: v ? (/^[\d,]+$/.test(v) && what ? `${v} ${one(v, what)}` : v) : null };
}
