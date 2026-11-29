import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { AccessLog, type AccessMe } from "@/components/settings/access-log";

// Settings → Access log (0250): who signed in, changed, downloaded or opened what, with insights.
// Management and the principal see it; the office only when the institution allows; a university's
// central admins see every campus. The lists load straight from the browser (the database checks access).
export default async function AccessLogPage() {
  const denied = await guardTab("/dashboard/settings/access-log");
  if (denied) return denied;
  const supabase = await createClient();
  const { data } = await supabase.rpc("access_log_me" as never);
  const me = data as unknown as AccessMe | null;
  if (!me?.can_view) {
    return (
      <div>
        <PageHeader title="Access log" />
        <EmptyState art="no-access" title="The access log is for management and the principal" hint="The principal can let the office see it in these settings." />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Access log" description="Every sign-in, change, download and look at sensitive records, person by person. Entries can never be edited." />
      <AccessLog me={me} />
    </div>
  );
}
