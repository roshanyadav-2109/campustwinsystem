import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { SupportAccess, type SupportInfo } from "@/components/settings/support-access";
import { YearSwitchUndo } from "@/components/promotion/year-switch-undo";

// Settings → Support access (0265): who your CampusTwin support officer is, and letting them in
// for a while (read-only by default). Everything they open is in the Access log.
export default async function SupportAccessPage() {
  const denied = await guardTab("/dashboard/settings/support");
  if (denied) return denied;
  // CampusTwin Support working here (0273) never manages its own access
  if ((await getSession())?.support) {
    // a "Start the new year" made today can be undone by support only (0802)
    const db = await createClient();
    const { data: sw } = await db.from("year_switch" as never).select("id, switched_at, switched_by_name, undone_at, from_year_id, to_year_id").order("switched_at", { ascending: false }).limit(1).maybeSingle();
    const w = sw as { id: number; switched_at: string; switched_by_name: string | null; undone_at: string | null; from_year_id: number; to_year_id: number } | null;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const sameDay = w && !w.undone_at && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(w.switched_at)) === today;
    let label = "";
    if (sameDay) {
      const { data: ys } = await db.from("academic_year").select("id, name").in("id", [w.from_year_id, w.to_year_id]);
      const name = (id: number) => ((ys ?? []) as { id: number; name: string }[]).find((y) => y.id === id)?.name ?? "";
      label = `${name(w.to_year_id)} was started today${w.switched_by_name ? ` by ${w.switched_by_name}` : ""}, after ${name(w.from_year_id)}.`;
    }
    return (
      <div className="space-y-5">
        <PageHeader title="Support access" />
        {sameDay && w && <YearSwitchUndo switchId={w.id} label={label} />}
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
