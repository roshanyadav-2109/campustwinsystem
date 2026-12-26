import { guardTab } from "@/lib/access";
import { sendTo } from "@/lib/product-redirect";
import { hw } from "@/lib/words";
import { getCurrentYear, getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { getInstalments } from "@/lib/data/fees";
import { None } from "@/components/student/record-list";
import { FeesHead } from "@/components/settings/fees-head";
import { Instalments } from "@/components/settings/fees-rules";

export default async function InstalmentsPage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  // a school whose fees are kept in Eternity Finance sets them there (0867)
  sendTo("finance", await getSession(), "fee_setup", "/fees/years");
  const year = await getCurrentYear();
  if (!year) return <><FeesHead at="/instalments" /><None art="no-school-year">{await hw("No school year is open yet")}. The office starts each new year on the Promotion page. CampusTwin support opens a new institution's first year.</None></>;
  const supabase = await createClient();
  const [instalments, { data: yr }] = await Promise.all([
    getInstalments(year.id),
    supabase.from("academic_year").select("start_date").eq("id", year.id).single(),
  ]);
  return <Instalments instalments={instalments} yearStart={yr?.start_date ?? `${new Date().getFullYear()}-04-01`} yearName={year.name} />;
}
