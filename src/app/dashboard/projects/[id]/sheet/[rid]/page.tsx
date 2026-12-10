import Link from "next/link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/empty";
import { PrintButton } from "@/components/portfolio/portfolio-controls";
import { day } from "@/components/graduation/bits";
import type { Criterion } from "@/components/projects/types";

type Sheet = {
  review: { id: number; name: string; kind: "review" | "viva"; held_on: string | null; criteria: Criterion[]; max_marks: number };
  offering: { id: number; title: string; course: string; department: string | null; semester: string };
  school: string;
  rows: { group: string; group_id: number; title: string | null; guide: string | null; student: string; adm: string; scores: number[] | null; total: number | null;
    absent: boolean | null; remark: string | null; examiner: string | null; examiner_org: string | null; at: string | null; panel: string[] }[];
};

// The marks sheet of one review, to print and sign; for the final viva it is the joint sheet (internal and external examiners).
export default async function ProjectSheetPage({ params }: { params: Promise<{ id: string; rid: string }> }) {
  const denied = await guardTab("/dashboard/projects");
  if (denied) return denied;
  const { id, rid } = await params;
  const { data } = await (await createClient()).rpc("project_marks_sheet" as never, { p_review: Number(rid) } as never);
  const d = data as unknown as Sheet | null;
  if (!d || !Number.isInteger(Number(rid))) return <EmptyState art="no-results" title="Sheet not found" />;
  const viva = d.review.kind === "viva";
  const examiners = Array.from(new Set(d.rows.filter((r) => r.examiner).map((r) => `${r.examiner}${r.examiner_org ? `, ${r.examiner_org}` : ""}`)));
  const panel = Array.from(new Set(d.rows.flatMap((r) => r.panel)));
  return (
    <div className="print-area mx-auto max-w-5xl rounded-md border border-hair bg-surface p-6 print:max-w-none print:border-0 print:p-0">
      <p className="mb-3 text-[13px] text-ink-500 print:hidden"><Link href={`/dashboard/projects/${id}?tab=reviews`} className="hover:underline">Back to the project</Link></p>
      <div className="mb-4 flex items-start justify-between gap-4 border-b border-hair pb-4">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-900">{d.school}</h1>
          <p className="text-[14px] text-ink-900">{viva ? "Project viva voce: joint marks sheet" : `Project ${d.review.name}: marks sheet`}</p>
          <p className="text-[13px] text-ink-500">{d.offering.course}{d.offering.department ? `, ${d.offering.department}` : ""}, {d.offering.semester}. {d.offering.title}.
            {d.review.held_on ? ` Held on ${day(d.review.held_on)}.` : ""}</p>
        </div>
        <PrintButton />
      </div>
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr className="border-b border-ink-900 text-left">
            <th className="py-1.5 pr-2 font-semibold">Group</th><th className="py-1.5 pr-2 font-semibold">Title</th><th className="py-1.5 pr-2 font-semibold">Guide</th>
            <th className="py-1.5 pr-2 font-semibold">Student</th>
            {d.review.criteria.map((c, i) => <th key={i} className="py-1.5 pr-2 font-semibold">{c.label} ({c.max})</th>)}
            <th className="py-1.5 font-semibold">Total ({d.review.max_marks})</th>
          </tr>
        </thead>
        <tbody>
          {d.rows.map((r, i) => (
            <tr key={i} className="border-b border-hair align-top">
              <td className="py-1.5 pr-2">{r.group}</td><td className="max-w-[220px] py-1.5 pr-2">{r.title ?? ""}</td><td className="py-1.5 pr-2">{r.guide ?? ""}</td>
              <td className="py-1.5 pr-2">{r.student}<span className="block text-ink-500">{r.adm}</span></td>
              {d.review.criteria.map((_, j) => <td key={j} className="py-1.5 pr-2 tabular-nums">{r.absent ? "" : r.scores?.[j] ?? ""}</td>)}
              <td className="py-1.5 tabular-nums">{r.absent ? "Absent" : r.total ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.rows.length === 0 && <p className="py-3 text-[13px] text-ink-500">No students to show.</p>}
      <div className="mt-10 grid grid-cols-2 gap-8 text-[12.5px] sm:grid-cols-3">
        {viva ? (
          <>
            <div><div className="h-10 border-b border-ink-900" /><p className="mt-1">Internal examiner</p></div>
            <div><div className="h-10 border-b border-ink-900" /><p className="mt-1">External examiner{examiners.length ? `: ${examiners.join("; ")}` : ""}</p></div>
            <div><div className="h-10 border-b border-ink-900" /><p className="mt-1">Head of Department</p></div>
          </>
        ) : (
          <>
            <div><div className="h-10 border-b border-ink-900" /><p className="mt-1">Panel{panel.length ? `: ${panel.join(", ")}` : ""}</p></div>
            <div><div className="h-10 border-b border-ink-900" /><p className="mt-1">Project coordinator</p></div>
            <div><div className="h-10 border-b border-ink-900" /><p className="mt-1">Head of Department</p></div>
          </>
        )}
      </div>
    </div>
  );
}
