import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { StudentCertCourses } from "@/components/cert-courses/student";
import { StaffCertCourses } from "@/components/cert-courses/staff";
import type { CcHome, MoocRow } from "@/components/cert-courses/types";

// Certification courses (0996), colleges and universities. Students see Available, My courses (the institution's courses and the
// SWAYAM / NPTEL / MOOC ones they reported under Courses) and Certificates. Staff run the institution's own courses.
export default async function CertificationCoursesPage() {
  const denied = await guardTab("/dashboard/certification-courses");
  if (denied) return denied;
  const supabase = await createClient();
  const { data } = await supabase.rpc("cc_home" as never);
  const d = (data ?? { on: false }) as unknown as CcHome;
  if (!d.on) return <EmptyState art="no-results" title="Certification courses are for colleges and universities" hint="Your institution has not switched this on." />;
  const verifyBase = `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/`;
  if (d.student) {
    // outside courses the student reported (0470); the institution's own courses are in `mine`
    const { data: ext } = await supabase.schema("acad" as never).from("external_credit" as never)
      .select("id, platform, course_name, provider, credits, grade, completed_on, status, note, file_key, cert_enrolment_id").is("cert_enrolment_id", null).order("created_at", { ascending: false }).limit(50);
    const mooc: MoocRow[] = ((ext ?? []) as unknown as (Omit<MoocRow, "has_file"> & { file_key: string | null })[]).map(({ file_key, ...x }) => ({ ...x, has_file: !!file_key }));
    return (
      <div className="max-w-3xl space-y-4">
        <PageHeader title="Certification courses" description="Courses your institution runs, and outside courses you have reported." />
        <StudentCertCourses available={d.available ?? []} mine={d.mine ?? []} certs={d.certificates ?? []} mooc={mooc} verifyBase={verifyBase} />
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Certification courses" description="Value-added and add-on courses run by the institution." />
      <StaffCertCourses courses={d.courses ?? []} create={d.create ?? null} canExport={!!d.export} />
    </div>
  );
}
