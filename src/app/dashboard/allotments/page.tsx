import { createClient } from "@/lib/supabase/server";
import { getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { AllotmentsTable, type AllotRow } from "@/components/allotments/allotments-table";
import { guardTab, roleCanOpen } from "@/lib/access";
import { getSession } from "@/lib/session";
import Link from "@/components/ui/hover-link";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AllotmentsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/allotments");
  if (denied) return denied;
  const sp = await searchParams;
  const initialTeacher = typeof sp.teacher === "string" ? sp.teacher : "";
  const supabase = await createClient();
  const { t } = await getDashT();
  const [year, roles, session] = await Promise.all([getCurrentYear(), getSetupRoles(), getSession()]);
  // allotments are changed with the teachers' set-up (Teachers and assignments); say where, for those who may change them
  const editHref = "/dashboard/settings/teachers#assignments";
  const canEdit = roles.allotments && !!session && roleCanOpen(session.navRole, "/dashboard/settings/teachers", session.school.modules, session.school.edition, session.accessTypes);

  const { data } = await supabase
    .from("teacher_allotment")
    .select("id, is_class_teacher, staff:staff_id(full_name), section:section_id(name, class:class_id(name, level)), subject:subject_id(name)")
    .eq("academic_year_id", year?.id ?? -1);

  const rows: AllotRow[] = (data ?? []).map((a) => {
    const sec = a.section as unknown as { name: string; class: { name: string; level: number } } | null;
    return {
      id: a.id,
      staffName: (a.staff as unknown as { full_name: string } | null)?.full_name ?? "—",
      className: sec?.class.name ?? "—",
      classLevel: sec?.class.level ?? 99,
      sectionLabel: sec ? `${sec.class.name}-${sec.name}` : "—",
      subject: (a.subject as unknown as { name: string } | null)?.name ?? null,
      isCt: a.is_class_teacher,
    };
  });

  return (
    <div>
      <PageHeader title={t("nav.allotments")}
        description={canEdit ? "Who teaches what this year. Add, change or remove allotments and class teachers in Teachers and assignments." : undefined}
        actions={canEdit ? <Link href={editHref} className="inline-flex h-8 items-center rounded-sm bg-[#2a5ee0] px-3 text-[13px] font-medium text-white hover:bg-[#2350c4]">Change allotments</Link> : undefined} />
      {roles.erp_here && !roles.allotments && <p className="mb-3 rounded-sm border border-hair bg-panel px-3 py-2 text-[13px] text-ink-700">{erpHandles(roles, "teacher allotments and class teachers")}</p>}
      <AllotmentsTable rows={rows} initialTeacher={initialTeacher} />
    </div>
  );
}
