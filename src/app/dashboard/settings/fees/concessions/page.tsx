import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendTo } from "@/lib/product-redirect";
import { getConcessionTypes, getFeeHeads } from "@/lib/data/fees";
import { ConcessionTypesManager } from "@/components/fees/fees-plan";

export default async function ConcessionsPage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  // a school whose fees are kept in Eternity Finance sets them there (0867)
  sendTo("finance", await getSession(), "fee_setup", "/fees/rules");
  const [types, heads] = await Promise.all([getConcessionTypes(), getFeeHeads()]);
  return <div className="max-w-3xl"><ConcessionTypesManager types={types} heads={heads} /></div>;
}
