// Our picture (public/art/home) for each thing that waits for a person, and its words: what it is, then which one.
const PIC: Record<string, string> = {
  hw: "assignments", late: "assignments", scripts: "test", cia: "grade-card", choices: "certificate", letters: "certificate", leave: "exam-timetable", staffLeave: "exam-timetable", over: "exam-timetable",
  help: "results", risk: "results", fees: "pay-fees", overdue: "pay-fees",
};
export const picFor = (key: string, href: string) => PIC[key] ?? (/\/marks/.test(href) ? "grade-card" : /attendance|lectures|\/leave/.test(href) ? "attendance" : "fee-receipt");
/** The long label of a wide home as a card's two lines: a short name, and under it what about it. Keys: todoItems, waitingLines and the heads' own lines. */
const SAY: Record<string, (label: string) => [string, string?]> = {
  att: (l) => ["Attendance", l.replace(/ attendance$/, "")],
  hw: (l) => [l.split(" ")[0], "To check"], scripts: () => ["Answer scripts", "To mark"], board: () => ["Questions", "From students"], leave: () => ["Student leave", "To decide"], risk: () => ["Students at risk", "Your class"],
  attendance: () => ["Attendance", "Some not marked"], marks: () => ["Marks", "Not shared with families"], enquiries: () => ["Enquiries", "To call back"], overdue: () => ["Fee bills", "Past the due date"],
  letters: () => ["Fee letters", "Asked for"], staffLeave: () => ["Staff leave", "To decide"], desk: () => ["Requests", "Open"], help: () => ["Students", "Who need help"], discipline: () => ["Discipline", "Open incidents"],
  short: (l) => ["Attendance", l.replace(/ attendance$/, "")], over: (l) => ["Teacher load", l.replace(/^Teachers with more/, "More")], fees: (l) => ["Fees overdue", l.replace(/ with fees overdue$/, "").replace(/^Fees overdue$/, "")],
};
export const sayFor = (key: string, label: string): [string, string?] => SAY[key]?.(label) ?? (/^[me]/.test(key) && key !== "marks" ? ["Marks", label] : [label]);
