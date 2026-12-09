/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { PageHeader, btnGhost } from "@/components/ui";
import { CampusLinks, type CampusLinksData } from "@/components/campus-links";

export const metadata = { title: "Campus links" };

// One list per institution (0881): each campus's organisation in every product, saved by ID.
export default async function CampusLinksPage() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const { data } = await (ctx.db as any).schema("public").rpc("campus_links", { p_product: "ops", p_org: null });
  return (
    <>
      <PageHeader title="Campus links" sub="Each campus's organisation in the other Eternity products.">
        <Link href="/settings" className={btnGhost}>Settings</Link>
      </PageHeader>
      <CampusLinks data={(data ?? null) as CampusLinksData | null} base="/settings/campuses" />
    </>
  );
}
