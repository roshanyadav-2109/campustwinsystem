import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { AccreditationTabs, type Summary } from "@/components/accreditation/accreditation-tabs";
import type { ObeSummary } from "@/components/accreditation/naac-export";
import { getSetupRoles, erpHandles } from "@/lib/setup-roles";
import { placementFigures, placementText } from "@/lib/linkd-placement";

// Accreditation (0270): NAAC by criterion, NBA outcomes and attainment, the NIRF data sheet, and course outcomes.
// The IQAC, the head (and a Registrar where the head ticked it) work here; governing, deputy heads and deans read.
export default async function AccreditationPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const denied = await guardTab("/dashboard/accreditation");
  if (denied) return denied;
  const session = await getSession();
  if (!session) return null;
  if (!session.school.higherEd) return <EmptyState art="no-results" title="Accreditation is for colleges and universities" hint="Schools don't need NAAC, NBA or NIRF reports." />;
  const supabase = await createClient();
  const [{ data: summary }, { data: obe }, { data: progs }, { data: courses }, sp, roles, { data: examM }] = await Promise.all([
    supabase.rpc("accreditation_summary" as never),
    supabase.rpc("obe_summary" as never),
    supabase.from("programme" as never).select("id, code, name").order("code"),
    supabase.schema("acad" as never).from("course" as never).select("id, code, name").order("code").limit(1000),
    searchParams, getSetupRoles(),
    supabase.rpc("naac_exam_metrics" as never),
  ]);
  // LINK-D (0591): graduation outcomes and NAAC 5.2 from Eternity Placement when that link is on (counts only)
  const { data: pctx } = summary ? await supabase.rpc("accreditation_placement_ctx" as never) : { data: null };
  const pc = pctx as { on?: boolean; orgs?: string[]; year?: number } | null;
  const figures = pc?.on && pc.orgs?.length && pc.year ? await placementFigures(pc.orgs, pc.year) : null;
  if (!summary) return <EmptyState art="no-results" title="You don't have access to this page" hint="Accreditation is run by the IQAC coordinator. Ask the head of the institution to give you the IQAC title (see Who to contact)." />;
  return (
    <div className="space-y-4">
      <PageHeader title="Accreditation" description="NAAC (SSR, AQAR), NBA (SAR) and NIRF data from what CampusTwin already holds, what is still missing, and outcome-based education: outcomes, question-wise marks, rubrics, surveys, attainment against targets and action plans." />
      <AccreditationTabs summary={{ ...(summary as unknown as Summary), placement: figures ? placementText(figures) : null, exam: (examM ?? null) as unknown as Summary["exam"] }} obe={(obe ?? null) as unknown as ObeSummary} initial={sp.tab} canSwitch={roles.registrar_switch}
        switchNote={roles.registrar_switch ? null : roles.erp_here ? erpHandles(roles, "this switch (Settings, Roles and positions)") : "Only the head of the institution changes this."}
        programmes={((progs ?? []) as unknown as { id: number; code: string; name: string }[]).map((p) => ({ id: p.id, label: `${p.code} ${p.name}` }))}
        courses={((courses ?? []) as unknown as { id: number; code: string; name: string }[]).map((c) => ({ id: c.id, label: `${c.code} ${c.name}` }))} />
    </div>
  );
}
