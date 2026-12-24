import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { SettingsHead } from "@/components/settings/kit";
import { None } from "@/components/student/record-list";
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
  if (!me?.can_view) return <><SettingsHead title="Access log" /><None>Only management and the principal see the access log. The principal can let the office see it too.</None></>;
  return <AccessLog me={me} />;
}
