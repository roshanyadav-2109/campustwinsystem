import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import { APPROVAL_LABEL, APPROVAL_TONE, type ResumeView } from "@/lib/resume";
import { ActionForm } from "@/components/action-form";
import { PageHeader, Status, btnGhost, btnPrimary, inputBase, linkCls } from "@/components/ui";
import { ResumeDoc, ResumePrintStyles } from "@/components/resume-doc";
import { ResumePrintButton } from "@/components/resume-print-button";
import { reviewResume } from "../../../actions";

export const metadata = { title: "Resume" };

// Office/faculty view of a student's built resume (viewing is logged), with approve / ask for changes.
export default async function OfficeResume({ params }: { params: Promise<{ id: string; rid: string }> }) {
  const { id, rid } = await params;
  const sid = Number(id), r_id = Number(rid);
  if (!Number.isInteger(sid) || !Number.isInteger(r_id)) notFound();
  const ctx = await getCtx();
  if (!ctx.isStaff && !ctx.isFaculty) redirect("/home");
  const { data } = await loose(ctx.db).rpc("resume_view", { p_org: ctx.org.id, p_id: r_id });
  const r = data as ResumeView | null;
  if (!r || r.student.id !== sid) notFound();
  return (
    <div>
      <ResumePrintStyles />
      <PageHeader title={`${r.student.name}: ${r.title}`} sub={<Status tone={APPROVAL_TONE[r.approval] ?? "off"}>{APPROVAL_LABEL[r.approval] ?? r.approval}</Status>}>
        <Link href={`/office/students/${sid}`} className={linkCls}>Back to the student</Link>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <ResumePrintButton />
        {!ctx.readOnly && r.approval !== "approved" && (
          <ActionForm action={reviewResume} className="flex flex-wrap gap-2">
            <input type="hidden" name="kind" value="built" /><input type="hidden" name="id" value={r.id} /><input type="hidden" name="student" value={sid} />
            <input name="note" placeholder="What to change (needed to ask)" maxLength={500} aria-label="Note" className={`${inputBase} w-64`} />
            <button name="decision" value="approve" className={btnPrimary}>Approve</button>
            <button name="decision" value="changes" className={btnGhost}>Ask for changes</button>
          </ActionForm>
        )}
      </div>
      <div className="overflow-x-auto rounded-md border border-cx-line"><ResumeDoc r={r} photoUrl={r.show_photo ? fileUrl("photo", sid) : null} /></div>
    </div>
  );
}
