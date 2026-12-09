/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { PageHeader, btnGhost } from "@/components/ui";
import { MainAdmin, type MainAdminData } from "@/components/main-admin";

export const metadata = { title: "Main admin" };

// The institution's main and backup admin (0883).
export default async function MainAdminPage() {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const { data } = await (ctx.db as any).schema("public").rpc("account_admins", { p_product: "ops", p_org: null });
  return (
    <>
      <PageHeader title="Main admin" sub="Who decides settings that cover every product.">
        <Link href="/settings" className={btnGhost}>Settings</Link>
      </PageHeader>
      <MainAdmin data={(data ?? null) as MainAdminData | null} base="/settings/admins" />
    </>
  );
}
