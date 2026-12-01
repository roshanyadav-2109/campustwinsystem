import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fileUrl } from "@/lib/files";
import { APPROVAL_LABEL, APPROVAL_TONE, type ResumeView } from "@/lib/resume";
import { PageHeader, Section, Status, linkCls } from "@/components/ui";
import { ResumeEditor } from "@/components/resume-editor";
import { ResumeDoc } from "@/components/resume-doc";
import { saveResume } from "../actions";

export const metadata = { title: "Edit resume" };

export default async function EditResume({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rid = Number(id);
  if (!Number.isInteger(rid) || rid <= 0) notFound();
  const ctx = await requireStudent();
  const [{ data }, { data: st }] = await Promise.all([
    loose(ctx.db).rpc("resume_view", { p_org: ctx.org.id, p_id: rid }),
    loose(ctx.db).from("student_settings").select("allow_photo, require_resume_approval").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const r = data as ResumeView | null;
  if (!r || r.student.id !== ctx.studentId) notFound();
  return (
    <div>
      <PageHeader title={r.title} sub={st?.require_resume_approval ? <Status tone={APPROVAL_TONE[r.approval] ?? "off"}>{APPROVAL_LABEL[r.approval] ?? r.approval}</Status> : "Saved resumes are ready to use."}>
        <Link href={`/s/resume/${rid}/print`} className={linkCls}>Print or save as PDF</Link>
        <Link href="/s/resume" className={linkCls}>All resumes</Link>
      </PageHeader>
      {r.review_note && <p className="mb-4 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13.5px] text-cx-text-2">Note from the office: {r.review_note}</p>}
      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Section title="Content">
          <ResumeEditor id={r.id} title={r.title} template={r.template} data={r.data ?? {}} showPhoto={r.show_photo} photoAllowed={!!st?.allow_photo} save={saveResume} readOnly={ctx.readOnly} />
        </Section>
        <Section title="Preview" flush>
          <div className="overflow-x-auto bg-cx-raised p-3"><ResumeDoc r={r} photoUrl={r.show_photo ? fileUrl("photo", r.student.id) : null} /></div>
        </Section>
      </div>
    </div>
  );
}
