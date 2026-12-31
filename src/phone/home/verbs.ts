// What the button beside a waiting thing says (owner, 31 Dec 2026: a button with its verb on every row, never only an arrow).
const WORDS: Record<string, string> = {
  // student
  late: "Submit", due: "Submit", pay: "Pay", minimum: "View",
  // teacher
  att: "Take", hw: "Check", scripts: "Mark", board: "Answer", leave: "Decide", risk: "View", fees: "View",
  // principal and office
  attendance: "View", enquiries: "Call", overdue: "View", letters: "Open", staffLeave: "Decide", desk: "Open",
  help: "View", discipline: "View", short: "View", over: "View",
  // head of department
  cia: "Sign off", choices: "Approve", relax: "Decide",
  // front office
  v: "View", id: "Print", c: "View", b: "Track",
};
/** Under the name only what helps to act: money, a day, a sheet sent back. Never how many are left (owner, 31 Dec 2026: "makes no sense and just increases text"). */
export function words(key: string, value: unknown): { act: string; line: string | null } {
  const v = value == null ? "" : String(value);
  if (/ marks$/.test(v)) return { act: "Enter", line: null };
  if (v === "Returned") return { act: "Correct", line: v };
  return { act: WORDS[key] ?? "View", line: /₹|^By /.test(v) ? v : null };
}
