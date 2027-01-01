// Our picture (public/art/home) for each thing that waits for a person, and the whole sentence of the banner's button.
const PIC: Record<string, string> = {
  hw: "assignments", late: "assignments", scripts: "test", cia: "grade-card", choices: "certificate", letters: "certificate", leave: "exam-timetable", staffLeave: "exam-timetable", over: "exam-timetable",
  help: "results", risk: "results", fees: "pay-fees", overdue: "pay-fees",
};
export const picFor = (key: string, href: string) => PIC[key] ?? (/\/marks/.test(href) ? "grade-card" : /attendance|lectures|\/leave/.test(href) ? "attendance" : "fee-receipt");
const SAY: Record<string, string> = { att: "Take attendance", hw: "Check homework", scripts: "Mark answer scripts", leave: "Decide on leave", staffLeave: "Decide on leave", attendance: "See sections", cia: "Sign off marks", choices: "Approve choices", fees: "See who", short: "See students", help: "See students", risk: "See students" };
export const sayFor = (key: string, act: string) => SAY[key] ?? (act === "Enter" ? "Enter marks" : act);
