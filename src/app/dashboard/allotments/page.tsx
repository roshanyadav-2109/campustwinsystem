import { createClient } from "@/lib/supabase/server";
import { getCurrentYear } from "@/lib/session";
import { AllotmentsTable, type AllotRow } from "@/components/allotments/allotments-table";
import { guardTab, roleCanOpen } from "@/lib/access";
import { getSession } from "@/lib/session";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AllotmentsPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/allotments");
  if (denied) return denied;
  const sp = await searchParams;
  const initialTeacher = typeof sp.teacher === "string" ? sp.teacher : "";
  const supabase = await createClient();
  const [year, roles, session] = await Promise.all([getCurrentYear(), getSetupRoles(), getSession()]);
  // allotments are changed with the teachers' set-up (Teachers and assignments); say where, for those who may change them
  const editHref = "/dashboard/settings/teachers#assignments";
  const canEdit = roles.allotments && !!session && roleCanOpen(session.navRole, "/dashboard/settings/teachers", session.school.modules, session.school.edition, session.accessTypes);

  const { data } = await supabase
    .from("teacher_allotment")
    .select("id, is_class_teacher, staff:staff_id(full_name, photo_path, gender), section:section_id(name, class:class_id(name, level)), subject:subject_id(name)")
    .eq("academic_year_id", year?.id ?? -1);

  const rows: AllotRow[] = (data ?? []).map((a) => {
    const sec = a.section as unknown as { name: string; class: { name: string; level: number } } | null;
    return {
      id: a.id,
      staffName: (a.staff as unknown as { full_name: string } | null)?.full_name ?? "",
      staffPhoto: (a.staff as unknown as { photo_path: string | null } | null)?.photo_path ?? null,
      staffGender: (a.staff as unknown as { gender: string | null } | null)?.gender ?? null,
      className: sec?.class.name ?? "",
      classLevel: sec?.class.level ?? 99,
      sectionLabel: sec ? `${sec.class.name}-${sec.name}` : "—",
      subject: (a.subject as unknown as { name: string } | null)?.name ?? null,
      isCt: a.is_class_teacher,
    };
  });

  return (
    <>
      <AllotmentsTable rows={rows} initialTeacher={initialTeacher} editHref={canEdit ? editHref : undefined} />
      {roles.erp_here && !roles.allotments && <p className="mt-5">{erpHandles(roles, "teacher allotments and class teachers")}</p>}
    </>
  );
}
