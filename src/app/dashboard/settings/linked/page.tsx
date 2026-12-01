import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Linked, type LinkPanel } from "./linked";

// Settings, Linked products (0563): which of the institution's Eternity products pass data to each other. Every product
// works alone; a link runs only when both products are here and the head or ERP coordinator switches it on.
export default async function LinkedProductsPage() {
  const denied = await guardTab("/dashboard/settings/linked");
  if (denied) return denied;
  const s = (await getSession())!;
  const may = s.isHead || s.erpCoordinator;
  const panel = may ? (await (await createClient()).rpc("link_panel" as never, { p_product: "campustwin", p_org: null } as never)).data as LinkPanel | null : null;
  return (
    <div className="space-y-5">
      <PageHeader title="Linked products" description="Every Eternity product your institution uses belongs to one account. Switch a link on to let two products share data; switch it off and each keeps working on its own." />
      {may && panel?.can_manage ? <Linked panel={panel} /> : <p className="text-[14px] text-ink-500">Only the head of the institution or the ERP coordinator can see and change product links.</p>}
    </div>
  );
}
