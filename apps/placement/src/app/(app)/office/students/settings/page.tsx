import Link from "next/link";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { ActionForm, Submit } from "@/components/action-form";
import { PageHeader, Section, btnPrimary, linkCls } from "@/components/ui";
import { saveStudentSettings } from "../actions";

export const metadata = { title: "Student settings" };

export default async function StudentSettings() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("student_settings").select("*").eq("org_id", ctx.org.id).maybeSingle();
  const s = (data ?? { require_resume_approval: false, allow_photo: false, students_upload_documents: true }) as Record<string, boolean>;
  const box = (name: string, label: string, note: string) => (
    <label className="flex items-start gap-2.5 py-1.5 text-[13.5px]">
      <input type="checkbox" name={name} defaultChecked={!!s[name]} className="mt-1" />
      <span><b className="font-medium text-cx-text">{label}</b><span className="block text-cx-text-2">{note}</span></span>
    </label>
  );
  return (
    <div>
      <PageHeader title="Student settings" sub="Profiles, documents and resumes"><Link href="/office/students" className={linkCls}>Students</Link></PageHeader>
      <Section>
        <ActionForm action={saveStudentSettings} className="space-y-2">
          {box("require_resume_approval", "The office approves resumes", "A resume can be used to apply only after the office or a faculty coordinator approves it. Any edit sends it back for approval.")}
          {box("students_upload_documents", "Students upload their own documents", "Marksheets and certificates go to the office to check. Turn this off if only the office adds documents.")}
          {box("allow_photo", "Allow a photo on resumes", "Off by default. When on, a student may add a photo and choose to show it on a resume.")}
          {!ctx.readOnly && <div className="pt-2"><Submit className={btnPrimary}>Save</Submit></div>}
        </ActionForm>
      </Section>
    </div>
  );
}
