/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireOwnerOrHead } from "@/lib/context";
import { MainAdmin, type MainAdminData } from "@/components/main-admin";

export const metadata = { title: "Main admin" };

// The institution's main and backup admin (0883).
export default async function MainAdminPage() {
  const { db, org } = await requireOwnerOrHead();
  const { data } = await (db as any).schema("public").rpc("account_admins", { p_product: "finance", p_org: org.id });
  return <MainAdmin data={(data ?? null) as MainAdminData | null} base="/settings/admins" />;
}
