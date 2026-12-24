"use client";
// The report cards a parent or a student sees. The staff desk is in ./staff-desk.tsx.
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { downloadPdf } from "@/lib/pdf";
import { reportCardPdf, type CardSnapshot } from "@/components/report-cards/pdf";
import { studentPhotos } from "@/app/dashboard/photos-action";

const fmt = (v: number | null | undefined) => (v == null ? "-" : Number.isInteger(v) ? String(v) : v.toFixed(1));

export function FamilyCards({ cards }: { cards: { id: number; studentId: number; snapshot: Record<string, unknown>; token: string; publishedAt: string }[] }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<number | null>(null);
  const base = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  return (
    <ul className="space-y-2">
      {cards.map((c) => {
        const s = c.snapshot as unknown as CardSnapshot;
        return (
          <li key={c.id} className="rounded-md border border-hair bg-white">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-ink-900">{s.student.name}: {s.term_name}</p>
                <p className="text-[12px] text-ink-500">{[s.class, s.year].filter(Boolean).join(", ")}
                  {s.percent != null && s.scheme.show_percent ? ` ${fmt(s.percent)}%` : ""}{s.grade && s.scheme.show_grades ? ` Grade ${s.grade}` : ""}
                  {" "}published {c.publishedAt}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Hide" : "View"}</Button>
              <Button size="sm" variant="subtle" disabled={pending} onClick={() => start(async () => { const pic = (await studentPhotos([c.studentId]))[c.studentId] ?? null; await downloadPdf(reportCardPdf(s, base + c.token, pic)); })}>Download PDF</Button>
            </div>
            {open === c.id && (
              <div className="overflow-x-auto border-t border-hair px-4 py-3">
                <table className="w-full text-[13px]">
                  <thead className="text-left text-ink-500"><tr><th className="py-1 font-medium">Subject</th>
                    {s.scheme.show_marks && <th className="py-1 text-right font-medium">Marks</th>}
                    {s.scheme.show_percent && <th className="py-1 text-right font-medium">%</th>}
                    {s.scheme.show_grades && <th className="py-1 pl-3 font-medium">Grade</th>}</tr></thead>
                  <tbody>{s.subjects.map((x) => (
                    <tr key={x.subject} className="border-t border-hair"><td className="py-1">{x.subject}</td>
                      {s.scheme.show_marks && <td className="py-1 text-right tabular">{x.total == null ? "-" : `${fmt(x.total)}/${fmt(x.max)}`}</td>}
                      {s.scheme.show_percent && <td className="py-1 text-right tabular">{fmt(x.percent)}</td>}
                      {s.scheme.show_grades && <td className="py-1 pl-3">{x.grade ?? "-"}</td>}</tr>))}
                  </tbody>
                </table>
                {s.remark && <p className="mt-2 text-[13px] text-ink-700"><span className="text-ink-500">Remark: </span>{s.remark}</p>}
                {s.attendance && <p className="mt-1 text-[13px] text-ink-700"><span className="text-ink-500">Attendance: </span>{s.attendance.present} of {s.attendance.working} days</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
