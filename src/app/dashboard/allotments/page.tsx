import { createClient } from "@/lib/supabase/server";
import { getCurrentYear } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { AllotmentsTable, type AllotRow } from "@/components/allotments/allotments-table";
import { guardTab } from "@/lib/access";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AllotmentsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/allotments");
  if (denied) return denied;
  const sp = await searchParams;
  const initialTeacher = typeof sp.teacher === "string" ? sp.teacher : "";
  const supabase = await createClient();
  const { t } = await getDashT();
  const [year, roles] = await Promise.all([getCurrentYear(), getSetupRoles()]);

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
      <PageHeader title={t("nav.allotments")} />
      {roles.erp_here && !roles.allotments && <p className="mb-3 rounded-sm border border-hair bg-panel px-3 py-2 text-[13px] text-ink-700">{erpHandles(roles, "teacher allotments and class teachers")}</p>}
      <AllotmentsTable rows={rows} initialTeacher={initialTeacher} />
    </div>
  );
}
