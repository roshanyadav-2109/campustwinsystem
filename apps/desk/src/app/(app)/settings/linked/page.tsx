/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireOwnerOrAdmin } from "@/lib/context";
import { LinkedProducts, type LinkPanel } from "@/components/linked-products";
import { DeskInboxMap, type InboxMap } from "@/components/desk-inbox-map";
import { setLink, attachAccount } from "./actions";
import { setInboxTeams } from "./inbox-actions";

export const metadata = { title: "Linked products" };

// Links between this product and the institution's other Eternity products (public.link_panel, 0563), and which Desk
// teams feed the Requests inbox of each other product (public.desk_inbox_map, 0590).
export default async function LinkedProductsPage() {
  const { db, org } = await requireOwnerOrAdmin();
  const [{ data }, { data: map }] = await Promise.all([
    (db as any).schema("public").rpc("link_panel", { p_product: "desk", p_org: org.id }),
    (db as any).schema("public").rpc("desk_inbox_map", { p_org: org.id }),
  ]);
  return (
    <div className="grid gap-4">
      <LinkedProducts panel={(data ?? { can_manage: false }) as LinkPanel} setLink={setLink} attach={attachAccount} />
      <DeskInboxMap map={(map ?? { can: false }) as InboxMap} save={setInboxTeams} />
    </div>
  );
}
