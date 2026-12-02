import { guardTab } from "@/lib/access";
import { hw } from "@/lib/words";
import { getCurrentYear } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getInstalments } from "@/lib/data/fees";
import { EmptyState } from "@/components/ui/empty";
import { InstalmentPlanner } from "@/components/fees/fees-plan";

export default async function InstalmentsPage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  const year = await getCurrentYear();
  if (!year) return <EmptyState title={await hw("No school year is open yet")} hint="The office creates each new year and starts it on the Promotion page; a brand-new institution's first year is opened by CampusTwin support. See Who to contact." />;
  const supabase = await createClient();
  const [instalments, { data: yr }] = await Promise.all([
    getInstalments(year.id),
    supabase.from("academic_year").select("start_date").eq("id", year.id).single(),
  ]);
  return <InstalmentPlanner instalments={instalments} yearStart={yr?.start_date ?? `${new Date().getFullYear()}-04-01`} yearName={year.name} />;
}
