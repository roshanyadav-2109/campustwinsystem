import { guardTab } from "@/lib/access";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";
import { createClient } from "@/lib/supabase/server";
import { PositionsPage, type Chart, type ExamCellInfo, type LogRow, type PositionRow, type TitleRow, type UnitRow } from "@/components/settings/positions";

// Settings → Roles and positions (colleges and universities).
export default async function RolesAndPositions() {
  const denied = await guardTab("/dashboard/settings/positions");
  if (denied) return denied;
  const supabase = await createClient();
  const [t, u, d, g, s, p, l, oc, roles, ec] = await Promise.all([
    supabase.from("position_title" as never).select("id, name, access_type, scope_level, active, sort").order("sort").order("name"),
    supabase.from("academic_unit" as never).select("id, code, name, kind, parent_id").order("name"),
    supabase.from("department" as never).select("id, code, name, unit_id").order("name"),
    supabase.from("programme" as never).select("id, code, name").order("name"),
    supabase.from("staff").select("id, full_name").order("full_name"),
    supabase.from("staff_position" as never).select("id, staff_id, title_id, unit_id, department_id, programme_id, starts_on, ends_on, acting").order("starts_on", { ascending: false }).limit(1000),
    supabase.from("position_log" as never).select("at, action, detail, staff:staff_id(id, full_name), by:by_staff(id, full_name)").order("at", { ascending: false }).limit(30),
    supabase.rpc("org_chart" as never),
    getSetupRoles(),
    supabase.rpc("exam_cell_account_info" as never),
  ]);
  // who gives which position is the database's rule (0272): the IT coordinator gives everything except
  // Head and Founder/Management; those stay with the head. The screen only hides what this person can't give.
  const ecInfo = (ec as unknown as { data: ExamCellInfo | null }).data;
  const grant = { head: roles.head_titles, erp: roles.erp_title, others: roles.others };
  const chart = (oc.data ?? { units: [], departments: [], programmes: [], positions: [] }) as unknown as Chart;
  return (
    <PositionsPage
      note={roles.erp_here && !roles.is_erp ? erpHandles(roles, `giving and ending positions${roles.head_titles ? " (you still give the Head and Founder/Management positions)" : ""}, titles and faculties`) : null}
      titles={(t.data ?? []) as unknown as TitleRow[]}
      units={(u.data ?? []) as unknown as UnitRow[]}
      departments={(d.data ?? []) as unknown as { id: number; code: string; name: string; unit_id: number | null }[]}
      programmes={(g.data ?? []) as unknown as { id: number; code: string; name: string }[]}
      staff={(s.data ?? []).map((x) => ({ id: x.id, name: x.full_name }))}
      positions={(p.data ?? []) as unknown as PositionRow[]}
      chart={{ ...chart, titles: chart.titles ?? [] }}
      log={(l.data ?? []) as unknown as LogRow[]}
      examCell={ecInfo} grant={grant} canGive={roles.positions} canTransfer={roles.others} canTitles={roles.titles}
      registrar={{ on: roles.registrar_does, canEdit: roles.registrar_switch, note: roles.registrar_switch ? null : roles.erp_here ? erpHandles(roles, "this switch") : "Only the head of the institution changes this." }} />
  );
}
