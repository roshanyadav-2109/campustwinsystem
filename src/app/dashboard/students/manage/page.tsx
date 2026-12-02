import { createClient } from "@/lib/supabase/server";
import { IdCardsForSection } from "@/components/students/id-cards";
import { CertificateBulkUpload } from "@/components/manage/students/certificate-bulk-upload";
import { CertificateRegisterUpload } from "@/components/manage/students/certificate-register-upload";
import { DetailsUpload } from "@/components/manage/students/details-upload";
import { UdiseExport } from "@/components/manage/students/udise-export";
import { PhotoBulkUpload } from "@/components/students/student-photo";
import { IncomingTransfers } from "@/components/students/incoming-transfers";
import { LeavingReports, type AbsenteeRow, type LeaverRow, type ProvisionalRow } from "@/components/manage/students/leaving-reports";
import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { getCurrentYear, getSession } from "@/lib/session";
import { getStaffScope } from "@/lib/data/scope";
import { getReference } from "@/lib/data/reference";
import { numParam, strParam } from "@/lib/utils";
import { StudentAdmin } from "@/components/manage/students/student-admin";
import { listStudents } from "./data";
import type { SectionRef } from "./rules";

type SP = Promise<Record<string, string | string[] | undefined>>;

// Manage School → Students (office only; the layout checks). This year's
// students, with search, class filter and paging in the address bar.
async function ManageStudentsPageBody({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [year, scope, session] = await Promise.all([getCurrentYear(), getStaffScope(), getSession()]);
  if (!year) {
    return <EmptyState art="nothing-yet" title="No academic year is set up yet" hint="The office creates each new year and starts it on the Promotion page; a brand-new institution's first year is opened by CampusTwin support. Then students can be managed here." />;
  }

  // the ERP coordinator (and CampusTwin Support working as one, 0273) adds students to any section
  const secList = !scope.isAdmin && session?.erpCoordinator
    ? (await getReference()).sections.map((s) => ({ id: s.id, name: s.name, class_name: s.class?.name ?? "", class_level: s.class?.level ?? 0 }))
    : scope.sections;
  const sections: SectionRef[] = secList.map((s) => ({
    id: s.id, label: `${s.class_name}-${s.name}`, className: s.class_name, sectionName: s.name, classLevel: s.class_level,
  }));
  const sectionId = numParam(sp.section);
  const page = Math.max(0, Math.floor(numParam(sp.page) ?? 0));
  const list = await listStudents({
    yearId: year.id,
    sectionId: sectionId && sections.some((s) => s.id === sectionId) ? sectionId : null,
    q: (strParam(sp.q) ?? "").trim(),
    left: strParam(sp.show) === "left",
    page,
  });

  // who left and why this year, and long absences (0622): the office and the head
  let leaving: { leavers: LeaverRow[]; absentees: AbsenteeRow[]; provisional: ProvisionalRow[] } | null = null;
  if (session?.isAdminScope) {
    const supabase = await createClient();
    const { data: yr } = await supabase.from("academic_year").select("start_date, end_date").eq("id", year.id).maybeSingle();
    const [lv, ab, pv] = await Promise.all([
      yr ? supabase.rpc("leavers_report" as never, { p_from: yr.start_date, p_to: [yr.end_date, new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)].sort()[1] } as never) : Promise.resolve({ data: [] }),
      supabase.rpc("long_absentees" as never, { p_days: 30 } as never),
      supabase.rpc("provisional_students" as never),
    ]);
    leaving = { leavers: (lv.data ?? []) as unknown as LeaverRow[], absentees: (ab.data ?? []) as unknown as AbsenteeRow[], provisional: (pv.data ?? []) as unknown as ProvisionalRow[] };
  }

  return (
    <div className="space-y-5">
      <StudentAdmin
        rows={list.rows}
        total={list.total}
        page={list.page}
        pageSize={list.pageSize}
        sections={sections}
        yearName={year.name}
        edition={session?.school.edition}
      />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {/* identity numbers, certificates, ID cards and UDISE stay with the office */}
        {session?.isAdminScope && <>
          <DetailsUpload />
          <IdCardsForSection sections={sections.map((x) => ({ id: x.id, label: x.label }))} />
          <CertificateBulkUpload />
          <CertificateRegisterUpload />
          <UdiseExport sections={sections.map((x) => ({ id: x.id, label: x.label }))} />
          <PhotoBulkUpload />
        </>}
        {leaving && <LeavingReports yearName={year.name} leavers={leaving.leavers} absentees={leaving.absentees} days={30} provisional={leaving.provisional} edition={session?.school.edition} />}
        {session?.school.higherEd && session.isAdminScope && <IncomingTransfers fee={((await (await createClient()).from("school").select("transfer_fee" as "id").eq("id", session.schoolId).maybeSingle()).data as unknown as { transfer_fee: number | null } | null)?.transfer_fee ?? null} />}
      </div>
    </div>
  );
}

// Guarded on its own address, so a shared link cannot open it for the wrong role.
export default async function ManageStudentsPage(props: Parameters<typeof ManageStudentsPageBody>[0]) {
  const denied = await guardTab("/dashboard/students/manage");
  if (denied) return denied;
  return (
    <div>
      <PageHeader title="Student records" description="Add, correct or upload student records." />
      {await ManageStudentsPageBody(props)}
    </div>
  );
}
