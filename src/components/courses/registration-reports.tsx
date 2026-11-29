"use client";
import { logDownload } from "@/lib/access-log-client";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export type ReportRow = { department: string; programme: string; section_id: number; section: string; total: number; open: number; held: number; registered: number; approved: number; electives_open: number };
export type CourseCount = { course_id: number; code: string; name: string; department: string | null; programmes: string | null; registered: number; approved: number; seat_limit: number | null; shared: boolean };

const csv = (name: string, head: string[], rows: (string | number | null)[][]) => {
  const esc = (v: unknown) => { let x = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const blob = new Blob(["﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  logDownload("CSV", name, { rows: rows.length });
};
const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-1.5 text-right tabular";

// Registration reports for the HoD, Dean, office and examinations department (each sees their own sections).
export function RegistrationReports({ rows, courses }: { rows: ReportRow[]; courses: CourseCount[] }) {
  const depts = [...new Set(rows.map((r) => r.department))];
  const sum = (xs: ReportRow[]) => xs.reduce((a, r) => ({ total: a.total + r.total, open: a.open + r.open, held: a.held + r.held, registered: a.registered + r.registered, approved: a.approved + r.approved, electives_open: a.electives_open + r.electives_open }),
    { total: 0, open: 0, held: 0, registered: 0, approved: 0, electives_open: 0 });
  const line = (key: string, label: string, x: ReturnType<typeof sum>, strong = false, lvl = 0) => (
    <tr key={key} className={`border-t border-hair ${strong ? "bg-[#fafafa] font-medium" : ""}`}>
      <td className="px-3 py-1.5" style={{ paddingLeft: `${0.75 + lvl * 1.25}rem` }}>{label}</td><td className={TD}>{x.total}</td><td className={TD}>{x.open}</td><td className={TD}>{x.held}</td><td className={TD}>{x.registered}</td><td className={TD}>{x.approved}</td>
      <td className={`${TD} ${x.electives_open ? "text-[#7A4A00]" : ""}`}>{x.electives_open}</td><td className={TD}>{x.total ? Math.round((100 * x.approved) / x.total) : 0}%</td></tr>);
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Semester registration by department" action={rows.length ? <Button size="sm" variant="ghost" onClick={() => csv("registration-by-section.csv", ["Department", "Programme", "Section", "Students", "Not registered", "On hold", "Waiting", "Approved", "Electives not chosen"],
          rows.map((r) => [r.department, r.programme, r.section, r.total, r.open, r.held, r.registered, r.approved, r.electives_open]))}>Download as a spreadsheet</Button> : undefined} />
        <CardBody className="overflow-x-auto p-0">
          {rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Semester registration has not opened, or none of your sections is on it.</p> : (
            <table className="w-full min-w-[44rem] text-[13px]">
              <thead className="text-left text-[12px] text-ink-500"><tr><th className={TH}>Department, programme, section</th><th className={`${TH} text-right`}>Students</th><th className={`${TH} text-right`}>Not registered</th><th className={`${TH} text-right`}>On hold</th>
                <th className={`${TH} text-right`}>Waiting</th><th className={`${TH} text-right`}>Approved</th><th className={`${TH} text-right`}>Electives open</th><th className={`${TH} text-right`}>Done</th></tr></thead>
              <tbody>
                {depts.map((d) => {
                  const dr = rows.filter((r) => r.department === d);
                  const progs = [...new Set(dr.map((r) => r.programme))];
                  return [line(`d-${d}`, d, sum(dr), true), ...progs.flatMap((p) => {
                    const pr = dr.filter((r) => r.programme === p);
                    return [line(`p-${d}-${p}`, p, sum(pr), false, 1), ...pr.map((r) => line(`s-${r.section_id}`, r.section, r, false, 2))];
                  })];
                })}
                {depts.length > 1 && line("all", "All", sum(rows), true)}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Courses: students registered" action={courses.length ? <Button size="sm" variant="ghost" onClick={() => csv("registration-by-course.csv", ["Code", "Course", "Department", "Programmes", "Registered", "Approved", "Seats"],
          courses.map((c) => [c.code, c.name, c.department, c.programmes, c.registered, c.approved, c.seat_limit == null ? "" : `${c.seat_limit}${c.shared ? " (shared)" : ""}`]))}>Download as a spreadsheet</Button> : undefined} />
        <CardBody className="overflow-x-auto p-0">
          {courses.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">No course registrations yet.</p> : (
            <table className="w-full min-w-[40rem] text-[13px]">
              <thead className="text-left text-[12px] text-ink-500"><tr><th className={TH}>Course</th><th className={TH}>Programmes</th><th className={`${TH} text-right`}>Registered</th><th className={`${TH} text-right`}>Approved</th><th className={`${TH} text-right`}>Seats</th></tr></thead>
              <tbody>{courses.map((c) => (
                <tr key={c.course_id} className="border-t border-hair">
                  <td className="px-3 py-1.5"><b>{c.code}</b> {c.name}{c.department ? <span className="block text-[11px] text-ink-500">{c.department}</span> : null}</td>
                  <td className="px-3 py-1.5 text-ink-700">{c.programmes}</td><td className={TD}>{c.registered}</td><td className={TD}>{c.approved}</td>
                  <td className={`${TD} ${c.seat_limit != null && c.registered >= c.seat_limit ? "text-down" : ""}`}>{c.seat_limit == null ? "" : `${c.seat_limit}${c.shared ? " shared" : ""}`}</td>
                </tr>))}</tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
