import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { SupportAccess, type SupportInfo } from "@/components/settings/support-access";

// Settings → Support access (0265): who your CampusTwin support officer is, and letting them in
// for a while (read-only by default). Everything they open is in the Access log.
export default async function SupportAccessPage() {
  const denied = await guardTab("/dashboard/settings/support");
  if (denied) return denied;
  // CampusTwin Support working here (0273) never manages its own access
  if ((await getSession())?.support) {
    return (
      <div>
        <PageHeader title="Support access" />
        <EmptyState art="no-access" title="Only the institution manages support access" hint="The Head or the ERP coordinator gives, extends or withdraws CampusTwin Support access. Ask them if you need more time." />
      </div>
    );
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("support_access_info" as never);
  if (error || !data) {
    return (
      <div>
        <PageHeader title="Support access" />
        <EmptyState art="no-access" title="Support access is for the head of the institution" hint="The principal or office see it when there is no head." />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Support access" description="CampusTwin support can't see your data unless you let them in here. You choose how long, and whether they can change anything." />
      <SupportAccess info={data as unknown as SupportInfo} />
    </div>
  );
}
