/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireOwnerOrHead } from "@/lib/context";
import { LinkedProducts, type LinkPanel } from "@/components/linked-products";
import { setLink, attachAccount } from "./actions";

export const metadata = { title: "Linked products" };

// Links between this product and the institution's other Eternity products (public.link_panel, 0563).
export default async function LinkedProductsPage() {
  const { db, org } = await requireOwnerOrHead();
  const { data } = await (db as any).schema("public").rpc("link_panel", { p_product: "finance", p_org: org.id });
  return <LinkedProducts panel={(data ?? { can_manage: false }) as LinkPanel} setLink={setLink} attach={attachAccount} />;
}
