import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { StaffMatching, type StaffPanel } from "./staff-matching";

// Staff matching (0570): link CampusTwin staff to Eternity HR employees. HR is the staff master while the link is on.
export default async function StaffMatchingPage() {
  const denied = await guardTab("/dashboard/settings/linked");
  if (denied) return denied;
  const supabase = await createClient();
  const { data } = await supabase.rpc("link_staff_panel" as never, { p_product: "campustwin", p_org: null } as never);
  const panel = (data ?? { can_manage: false }) as StaffPanel;
  return (
    <div className="space-y-5">
      <PageHeader title="Staff matching" description="Link each staff member to their Eternity HR employee record. Linked staff take their name, phone, designation, department and leaving date from HR." />
      {panel.can_manage ? <StaffMatching panel={panel} /> : <p className="text-[14px] text-ink-500">Only the office, the head or the ERP coordinator can match staff.</p>}
    </div>
  );
}
