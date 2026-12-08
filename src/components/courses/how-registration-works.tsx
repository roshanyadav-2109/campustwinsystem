// The one place the rules of course registration are explained; every screen links here instead of carrying notes.
const STUDENT: [string, string][] = [
  ["Register", "Register for the semester first. Your core courses are added for you. Overdue fees, an overdue library book or a hold stop registration until cleared."],
  ["Electives", "Pick one course in each group, or rank them if seats are allotted. You can change until the add and drop date."],
  ["Full courses", "Join the waiting list. When a seat frees up, the next student is registered and told."],
  ["Approval", "Your class teacher or Head of Department approves the slip. After that, ask the office to change a course."],
  ["Withdraw", "A withdrawn course shows W on the grade card: no credit, not in your SGPA or CGPA."],
  ["Retake", "Retake a course you have not passed with a junior section. The new result replaces the old one in your CGPA."],
  ["Outside credits", "Add a SWAYAM, NPTEL or other online course with its certificate. The office approves it."],
  ["Outside courses", "If your institution lists outside courses, register for them here like other courses. Compulsory ones are added for you. When you finish, report it under Outside credits."],
];
const STAFF: [string, string][] = [
  ["Opening", "Opening adds every student of a programme. Running it again adds only new students. Students can't register with overdue fees (unless extended), an overdue library book, or a hold."],
  ["Electives", "Choices stay open until the add and drop date. When students rank, allot after registration closes: each gets the best-ranked course with a seat and prerequisites met. Run it again after changes, then confirm."],
  ["Add and drop", "Students can't change courses between registration closing and add and drop opening. After it closes, only the office can."],
  ["Seats", "Seat limits are optional (Settings, Programmes). No limit means no waiting list. When a seat frees up, the next student waiting is registered and told."],
  ["Fees", "With pay to confirm, an elective stays provisional until its bill in Fees is paid. Core and retaken courses are not billed here."],
  ["Overrides", "Only the rules you tick are set aside. Each override is saved with your name and reason. Prerequisites are added in Settings, Programmes; an empty minimum grade means any pass."],
  ["Withdraw and retake", "Both are off until set in Setup. Withdrawn courses show W: no credit, not in SGPA or CGPA. A retake's new result replaces the old one."],
  ["Outside credits", "Record a course for a certificate you have seen; students add their own on My courses. The ABC list has one line per course by APAAR ID; add missing IDs on the student's details."],
  ["Outside courses", "Setup sets the rule: report after finishing only, choose from the list, all compulsory, or free choice. A programme can have its own rule. Students link their report to the registered course."],
];

export function HowRegistrationWorks({ who }: { who: "student" | "staff" }) {
  const items = who === "student" ? STUDENT : STAFF;
  return (
    <details className="relative text-[13px] [&_summary::-webkit-details-marker]:hidden">
      <summary className="cursor-pointer list-none text-[#2a5ee0] hover:underline">How registration works</summary>
      <div className="absolute left-0 top-full z-20 mt-2 w-[min(34rem,calc(100vw-2rem))] rounded-md border border-hair bg-surface p-4 shadow-[0_8px_24px_rgba(0,0,0,0.08)] sm:left-auto sm:right-0">
        <dl className="space-y-2">{items.map(([k, v]) => <div key={k}><dt className="font-semibold text-ink-900">{k}</dt><dd className="text-ink-700">{v}</dd></div>)}</dl>
      </div>
    </details>
  );
}
