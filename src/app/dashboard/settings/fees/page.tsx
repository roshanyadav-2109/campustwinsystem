import { guardTab } from "@/lib/access";
import { sendTo } from "@/lib/product-redirect";
import { hw } from "@/lib/words";
import { getCurrentYear, getSession } from "@/lib/session";
import { getStaffScope } from "@/lib/data/scope";
import { getFeeHeads, getFeeStructure } from "@/lib/data/fees";
import { EmptyState } from "@/components/ui/empty";
import { FeeHeadsManager, FeeStructureGrid } from "@/components/fees/fees-office";
import { HeadOptions } from "@/components/fees/fees-plan";
import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";

export default async function FeeStructurePage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  // a school whose fees are kept in Eternity Finance sets them there (0867)
  sendTo("finance", await getSession(), "fee_setup", "/fees/structures");
  const [year, scope] = await Promise.all([getCurrentYear(), getStaffScope()]);
  if (!year) return <EmptyState title={await hw("No school year is open yet")} hint="The office starts each new year on the Promotion page. CampusTwin support opens a new institution's first year." />;
  const supabase = await createClient();
  const [heads, structure, { count: paidRoutes }] = await Promise.all([
    getFeeHeads(), getFeeStructure(year.id),
    supabase.schema("ops").from("route").select("id", { count: "exact", head: true }).gt("annual_fee", 0),
  ]);
  // Transport is charged per bus route. A fee head for it as well would bill
  // riders twice and bill children who do not take the bus.
  const transportHead = heads.find((h) => h.is_active && /transport|bus/i.test(h.name));
  return (
    <div className="space-y-5">
      {transportHead && (
        <p role="alert" className="rounded-sm border border-[#F2C94C] bg-[#FFF8E1] px-4 py-3 text-[14px] text-ink-900">
          {paidRoutes
            ? <>The <strong>{transportHead.name}</strong> fee head charges every student, and bus routes also charge their riders. Switch the head off below so riders are not billed twice.</>
            : <>Charge transport per bus route so only bus riders pay. Set each route&apos;s yearly fee in <Link href="/dashboard/settings/transport" className="font-medium text-[#2a5ee0] underline">Buses and routes</Link>, then switch off the <strong>{transportHead.name}</strong> head.</>}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className="self-start"><FeeHeadsManager heads={heads} /></div>
        <FeeStructureGrid classes={scope.classes} heads={heads.filter((h) => h.is_active)} structure={structure} yearName={year.name} />
      </div>
      <HeadOptions heads={heads.filter((h) => h.is_active)} />
    </div>
  );
}
