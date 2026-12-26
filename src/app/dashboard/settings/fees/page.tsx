import { guardTab } from "@/lib/access";
import { sendTo } from "@/lib/product-redirect";
import { hw } from "@/lib/words";
import { getCurrentYear, getSession } from "@/lib/session";
import { getStaffScope } from "@/lib/data/scope";
import { getFeeHeads, getFeeStructure } from "@/lib/data/fees";
import { None } from "@/components/student/record-list";
import { FeeAmounts } from "@/components/settings/fees-amounts";
import { FeesHead } from "@/components/settings/fees-head";
import { createClient } from "@/lib/supabase/server";

export default async function FeeStructurePage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  // a school whose fees are kept in Eternity Finance sets them there (0867)
  sendTo("finance", await getSession(), "fee_setup", "/fees/structures");
  const [year, scope] = await Promise.all([getCurrentYear(), getStaffScope()]);
  if (!year) return <><FeesHead at="" /><None art="no-school-year">{await hw("No school year is open yet")}. The office starts each new year on the Promotion page. CampusTwin support opens a new institution's first year.</None></>;
  const supabase = await createClient();
  const [heads, structure, { count: paidRoutes }] = await Promise.all([
    getFeeHeads(), getFeeStructure(year.id),
    supabase.schema("ops").from("route").select("id", { count: "exact", head: true }).gt("annual_fee", 0),
  ]);
  // Transport is charged per bus route. A fee head for it as well would bill
  // riders twice and bill children who do not take the bus.
  const transportHead = heads.find((h) => h.is_active && /transport|bus/i.test(h.name));
  return (
    <FeeAmounts classes={scope.classes.map((c) => ({ id: c.id, name: c.name }))} heads={heads} amounts={Object.fromEntries(structure.map((r) => [`${r.class_id}:${r.fee_head_id}`, String(r.amount)]))}
      yearName={year.name} transport={transportHead ? { name: transportHead.name, paidRoutes: !!paidRoutes } : null} />
  );
}
