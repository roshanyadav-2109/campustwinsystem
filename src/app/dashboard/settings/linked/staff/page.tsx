import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { StaffMatching, type StaffPanel } from "./staff-matching";

// Staff matching (0570): link CampusTwin staff to Eternity HR employees. HR is the staff master while the link is on.
export default async function StaffMatchingPage() {
  const denied = await guardTab("/dashboard/settings/linked");
  if (denied) return denied;
  const supabase = await createClient();
  const { data } = await supabase.rpc("link_staff_panel" as never, { p_product: "campustwin", p_org: null } as never);
  const panel = (data ?? { can_manage: false }) as StaffPanel;
  const s = await getSession();
  return <StaffMatching panel={panel} maySync={!!(s?.isHead || s?.erpCoordinator)} />;
}
