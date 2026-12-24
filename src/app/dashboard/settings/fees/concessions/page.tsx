import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { sendTo } from "@/lib/product-redirect";
import { getConcessionTypes, getFeeHeads } from "@/lib/data/fees";
import { Concessions } from "@/components/settings/fees-rules";

export default async function ConcessionsPage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  // a school whose fees are kept in Eternity Finance sets them there (0867)
  sendTo("finance", await getSession(), "fee_setup", "/fees/rules");
  const [types, heads] = await Promise.all([getConcessionTypes(), getFeeHeads()]);
  return <Concessions types={types} heads={heads} />;
}
