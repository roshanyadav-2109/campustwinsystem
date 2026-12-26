"use client";
import { termName } from "@/lib/terms";
import { PageHeader } from "@/components/ui/page-header";
import { Icon } from "@/ui/kit";
import { Button } from "@/components/ui/button";
import type { MyReg } from "@/components/courses/semester-registration";
import type { MyCourse } from "@/components/courses/courses";

const dmy = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

// The registration slip: printed, or saved as PDF from the browser's print dialog.
export function RegistrationSlip({ school, student, semester, reg, courses }: { school: string; student: { name: string; id: number }; semester: { kind: string; starts_on: string; ends_on: string; no: number }; reg: MyReg; courses: MyCourse[] }) {
  const credits = courses.reduce((n, c) => n + Number(c.credits), 0);
  return (
    <div>
    <div className="print:hidden"><PageHeader title="Registration slip" back={{ href: "/dashboard/courses", label: "Courses" }} actions={<Button onClick={() => window.print()}><Icon name="printer" size={18} />Print or save as PDF</Button>} /></div>
    <div className="print-area kc-plain max-w-2xl space-y-4 bg-white text-[13px] text-ink-900">
      <div className="border-b border-ink-900 pb-2 text-center"><p className="text-[18px] font-semibold">{school}</p><p className="text-[14px]">Semester registration slip</p></div>
      <table className="w-full"><tbody>
        <tr><td className="w-40 py-0.5 text-ink-700">Student</td><td className="font-medium">{student.name}</td></tr>
        <tr><td className="py-0.5 text-ink-700">Semester</td><td>Semester {semester.no} ({semester.kind in { odd: 1, even: 1, summer: 1 } ? semester.kind : termName(semester.kind).toLowerCase()}), {dmy(semester.starts_on)} to {dmy(semester.ends_on)}</td></tr>
        <tr><td className="py-0.5 text-ink-700">Registered</td><td>{dmy(reg.registered_at)}{reg.late ? ` (late${reg.late_fine ? `, fee Rs ${Number(reg.late_fine)}` : ""})` : ""}</td></tr>
        <tr><td className="py-0.5 text-ink-700">Status</td><td>{reg.status === "approved" ? `Approved ${dmy(reg.approved_at)}${reg.approved_by ? ` by ${reg.approved_by}` : ""}` : "Waiting for approval"}</td></tr>
      </tbody></table>
      <table className="w-full border-collapse"><thead><tr className="border-b border-ink-900 text-left"><th className="py-1">Code</th><th>Course</th><th>Type</th><th className="text-right">Credits</th></tr></thead>
        <tbody>{courses.map((c) => <tr key={c.id} className="border-b border-hair"><td className="py-1">{c.code}</td><td>{c.name}</td><td>{c.group ? `Elective (${c.group})` : "Core"}</td><td className="text-right tabular">{Number(c.credits)}</td></tr>)}
          <tr><td colSpan={3} className="py-1 text-right font-medium">Total credits</td><td className="text-right font-semibold tabular">{credits}</td></tr></tbody></table>
      <div className="grid grid-cols-2 gap-8 pt-10 text-center text-[12px]"><p className="border-t border-ink-700 pt-1">Student</p><p className="border-t border-ink-700 pt-1">Class teacher / Head of Department</p></div>
    </div>
    </div>
  );
}
