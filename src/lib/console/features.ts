import "server-only";
import { consoleRpc } from "@/lib/support";
import { ROUTES } from "@/editions/registry";
import type { NavRole } from "@/lib/nav";

// The feature switches of one customer (1181): the catalogue comes from the database, as one tree of product > module > feature.
export type FeatureNode = { product: string; key: string; parent: string | null; name: string; pages: string[]; edition: "H" | "S" | null; who?: string };
export type FeatureOrg = { org: string; product: string; place: string; higher: boolean; off: string[] };
export type FeatureTree = { name: string; orgs: FeatureOrg[]; features: FeatureNode[] };

// Who uses a CampusTwin page, from the same list of pages that builds everyone's menu.
const WHO: [string, NavRole[]][] = [["Students", ["student"]], ["Parents", ["guardian"]], ["Teachers", ["subject_teacher", "class_teacher"]], ["Principal", ["principal"]], ["Office", ["office", "transport", "support"]]];
function whoUses(pages: string[]): string {
  const on = ROUTES.filter((r) => pages.some((p) => (p.startsWith("=") ? r.href === p.slice(1) : r.href === p)));
  const names = WHO.filter(([, roles]) => on.some((r) => r.roles.some((x) => roles.includes(x)))).map(([n]) => n);
  return names.length === WHO.length ? "Everyone" : names.length ? names.join(", ") : on.length ? "Office" : "";
}

export async function featureTree(email: string, account: string): Promise<FeatureTree | null> {
  const { data, error } = await consoleRpc<FeatureTree>("feature_tree", { p_by: email, p_account: account });
  if (error) throw new Error(error.message);
  if (!data) return null;
  return { ...data, features: data.features.map((f) => (f.product === "campustwin" && f.pages.length ? { ...f, who: whoUses(f.pages) } : f)) };
}
export async function featureAccounts(email: string): Promise<{ id: string; name: string; products: string[] }[]> {
  const { data, error } = await consoleRpc<{ id: string; name: string; products: string[] }[]>("feature_accounts", { p_by: email });
  if (error) throw new Error(error.message);
  return data ?? [];
}
