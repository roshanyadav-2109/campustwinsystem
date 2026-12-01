import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import type { ResumeView } from "@/lib/resume";
import { ResumeDoc, ResumePrintStyles } from "@/components/resume-doc";
import { ResumePrintButton } from "@/components/resume-print-button";
import { linkCls } from "@/components/ui";

export const metadata = { title: "Print resume" };

// Browser print: the page shows only the resume when printed (save as PDF from the print dialog). Nothing is rendered on the server.
export default async function PrintResume({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rid = Number(id);
  if (!Number.isInteger(rid) || rid <= 0) notFound();
  const ctx = await requireStudent();
  const { data } = await loose(ctx.db).rpc("resume_view", { p_org: ctx.org.id, p_id: rid });
  const r = data as ResumeView | null;
  if (!r || r.student.id !== ctx.studentId) notFound();
  return (
    <div>
      <ResumePrintStyles />
      <div className="mb-4 flex items-center gap-4">
        <ResumePrintButton />
        <Link href={`/s/resume/${rid}`} className={linkCls}>Back to editing</Link>
      </div>
      <div className="overflow-x-auto rounded-md border border-cx-line"><ResumeDoc r={r} photoUrl={r.show_photo ? fileUrl("photo", r.student.id) : null} /></div>
    </div>
  );
}
