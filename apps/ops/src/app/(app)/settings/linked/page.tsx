/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { LinkedProducts, type LinkPanel } from "@/components/linked-products";
import { setLink, attachAccount } from "./actions";

export const metadata = { title: "Linked products" };

// Links between Operations and the institution's other Eternity products (public.link_panel, 0563). The database
// allows the head or ERP coordinator of this campus only.
export default async function LinkedProductsPage() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const { data } = await (ctx.db as any).schema("public").rpc("link_panel", { p_product: "ops", p_org: null });
  return (
    <>
      <PageHeader title="Linked products" sub={<Link href="/settings" className="text-cx-link hover:underline">Back to settings</Link>} />
      <LinkedProducts panel={(data ?? { can_manage: false }) as LinkPanel} setLink={setLink} attach={attachAccount} />
    </>
  );
}
