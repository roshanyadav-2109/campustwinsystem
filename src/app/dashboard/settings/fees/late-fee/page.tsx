import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendTo } from "@/lib/product-redirect";
import { getLateRule } from "@/lib/data/fees";
import { LateFeeCard } from "@/components/fees/fees-plan";

export default async function LateFeePage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  // a school whose fees are kept in Eternity Finance sets them there (0867)
  sendTo("finance", await getSession(), "fee_setup", "/fees/rules");
  return <div className="max-w-4xl"><LateFeeCard rule={await getLateRule()} /></div>;
}
