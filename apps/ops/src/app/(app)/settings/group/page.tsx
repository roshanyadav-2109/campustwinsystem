/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { redirect } from "next/navigation";
import { getOpsCtx } from "@/lib/context";
import { PageHeader, btnGhost } from "@/components/ui";
import { GroupSettings, type GroupSettingsData } from "@/components/group-settings";

export const metadata = { title: "Group settings" };

// Trust group of the head office (0880): campuses, their links to HR / Desk / Operations, and who sees group figures.
export default async function GroupSettingsPage({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const ctx = await getOpsCtx();
  if (!ctx.admin) redirect("/home");
  const g = Number((await searchParams).g);
  const { data } = await (ctx.db as any).schema("public").rpc("group_settings", { p_product: "ops", p_org: null, p_group: Number.isSafeInteger(g) && g > 0 ? g : null });
  return (
    <>
      <PageHeader title="Group settings" sub="A head office and its campuses.">
        <Link href="/settings" className={btnGhost}>Settings</Link>
      </PageHeader>
      <GroupSettings data={(data ?? null) as GroupSettingsData | null} base="/settings/group" campusHref="/settings/campuses" />
    </>
  );
}
