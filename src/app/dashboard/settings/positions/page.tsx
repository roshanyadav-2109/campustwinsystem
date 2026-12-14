import { guardTab } from "@/lib/access";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";
import { RegistrarSwitch } from "@/components/settings/registrar-switch";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { PositionsAdmin, type TitleRow, type UnitRow, type PositionRow } from "@/components/settings/positions";
import { OrgChart, type Chart } from "@/components/settings/org-chart";
import { PositionHistory } from "@/components/settings/position-history";
import { ExamCellLogin, type ExamCellInfo } from "@/components/settings/exam-cell-login";

// Settings → Roles and positions (colleges and universities).
export default async function PositionsPage() {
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
    supabase.from("position_log" as never).select("at, action, detail, staff:staff_id(full_name), by:by_staff(full_name)").order("at", { ascending: false }).limit(30),
    supabase.rpc("org_chart" as never),
    getSetupRoles(),
    supabase.rpc("exam_cell_account_info" as never),
  ]);
  // who gives which position is the database's rule (0272): the IT coordinator gives everything except
  // Head and Founder/Management; those stay with the head. The screen only hides what this person can't give.
  const titleRows = (t.data ?? []) as unknown as TitleRow[];
  const ecInfo = (ec as unknown as { data: ExamCellInfo | null }).data;
  const grant = { head: roles.head_titles, erp: roles.erp_title, others: roles.others };
  const chart = (oc.data ?? { units: [], departments: [], programmes: [], positions: [] }) as unknown as Chart;
  return (
    <div className="space-y-4">
      <PageHeader title="Roles and positions" description="Name your titles (Vice Chancellor, Dean, Director, Head of Department), their access and scope, and who holds them. One person can hold several." />
      {roles.erp_here && !roles.is_erp && <p className="rounded-sm border border-hair bg-panel px-3 py-2 text-[13px] text-ink-700">{erpHandles(roles, `giving and ending positions${roles.head_titles ? " (you still give the Head and Founder/Management positions)" : ""}, titles and faculties`)}</p>}
      {ecInfo ? <ExamCellLogin info={ecInfo} /> : null}
      <OrgChart chart={chart} staff={(s.data ?? []).map((x) => ({ id: x.id, name: x.full_name }))} canEdit={roles.others} />
      <PositionHistory staff={(s.data ?? []).map((x) => ({ id: x.id, name: x.full_name }))} />
      <PositionsAdmin
        titles={titleRows}
        grant={grant}
        canTitles={roles.titles}
        units={(u.data ?? []) as unknown as UnitRow[]}
        departments={(d.data ?? []) as unknown as { id: number; code: string; name: string; unit_id: number | null }[]}
        programmes={(g.data ?? []) as unknown as { id: number; code: string; name: string }[]}
        staff={(s.data ?? []).map((x) => ({ id: x.id, name: x.full_name }))}
        positions={(p.data ?? []) as unknown as PositionRow[]}
        log={(l.data ?? []) as unknown as { at: string; action: string; detail: string; staff: { full_name: string } | null; by: { full_name: string } | null }[]}
        canEdit={roles.positions} />
      <RegistrarSwitch on={roles.registrar_does} canEdit={roles.registrar_switch} note={roles.registrar_switch ? null : roles.erp_here ? erpHandles(roles, "this switch") : "Only the head of the institution changes this."} />
    </div>
  );
}
