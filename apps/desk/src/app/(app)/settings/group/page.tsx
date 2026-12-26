/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireOwnerOrAdmin } from "@/lib/context";
import { GroupSettings, type GroupSettingsData } from "@/components/group-settings";

export const metadata = { title: "Group of campuses" };

// Trust group of the head office (0880): campuses, their links to HR / Desk / Operations, and who sees group figures.
export default async function GroupSettingsPage({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const { db, org } = await requireOwnerOrAdmin();
  const g = Number((await searchParams).g);
  const { data } = await (db as any).schema("public").rpc("group_settings", { p_product: "desk", p_org: org.id, p_group: Number.isSafeInteger(g) && g > 0 ? g : null });
  return <GroupSettings data={(data ?? null) as GroupSettingsData | null} base="/settings/group" campusHref="/settings/campuses" />;
}
