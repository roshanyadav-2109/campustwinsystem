"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { saveCsv } from "@/components/accreditation/csv";
import { exportRows } from "@/app/dashboard/certification-courses/actions";
import { CourseForm } from "./course-form";
import { Msg, useRun } from "./shared";
import { MODE, dmy, hrs, type CcCourse, type CcHome } from "./types";

const STATE: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed" };

// Staff home: the courses they run or read, a button to start one, the NAAC list.
export function StaffCertCourses({ courses, create, canExport }: { courses: CcCourse[]; create: CcHome["create"]; canExport: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {create && !adding && <Button size="sm" onClick={() => setAdding(true)}>New course</Button>}
        {canExport && <ExportNaac />}
      </div>
      {adding && create && (
        <Card>
          <CardHeader title="New certification course" action={<Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>} />
          <CardBody><CourseForm opts={create} onSaved={(id) => { setAdding(false); if (id) router.push(`/dashboard/certification-courses/${id}`); }} /></CardBody>
        </Card>
      )}
      <Card>
        <CardHeader title="Courses run by the institution" />
        {courses.length === 0 ? <CardBody><p className="text-[13.5px] text-ink-500">No course yet.</p></CardBody> : (
          <ul className="divide-y divide-hair">
            {courses.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
                <div className="min-w-0">
                  <Link href={`/dashboard/certification-courses/${c.id}`} className="text-[14px] font-medium text-[#2a5ee0] hover:underline">{c.title}</Link>
                  <p className="mt-0.5 text-[12.5px] text-ink-500">
                    {[c.department, hrs(c.hours), MODE[c.mode], c.starts_on ? `${dmy(c.starts_on)}${c.ends_on ? ` to ${dmy(c.ends_on)}` : ""}` : null, c.coordinator ? `Coordinator ${c.coordinator}` : null].filter(Boolean).join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[13px] text-ink-700">
                  <span>{c.enrolled}{c.seats ? ` of ${c.seats}` : ""} in</span>
                  {c.pending > 0 && <span className="text-ink-900">{c.pending} to decide</span>}
                  {c.waiting > 0 && <span>{c.waiting} waiting</span>}
                  <span className="text-ink-500">{STATE[c.status]}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// NAAC / NBA list: value-added courses offered, hours, students enrolled and completed
export function ExportNaac() {
  const { pending, msg, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(async () => {
        const r = await exportRows();
        if (!r.ok) return r;
        saveCsv("Value-added courses for NAAC.csv", ["Course", "Department", "Mode", "Hours", "Starts", "Ends", "Coordinator", "Seats", "Fee", "Credits", "Status", "Applied", "Enrolled", "Completed", "Certificates issued"],
          r.rows.map((x) => [x.title, x.department ?? "", MODE[x.mode] ?? x.mode, x.hours, x.starts_on ?? "", x.ends_on ?? "", x.coordinator ?? "", x.seats ?? "", x.fee ?? "", x.credits ?? "", x.status, x.applied, x.enrolled, x.completed, x.certificates]));
        return { ok: true as const, message: `${r.rows.length} course${r.rows.length === 1 ? "" : "s"} downloaded.` };
      })}>{pending ? "Preparing" : "Download for NAAC"}</Button>
      <Msg msg={msg} />
    </span>
  );
}
