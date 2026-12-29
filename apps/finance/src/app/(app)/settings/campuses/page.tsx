/* eslint-disable @typescript-eslint/no-explicit-any */
import { requireItOrHead } from "@/lib/context";
import { CampusLinks, type CampusLinksData } from "@/components/campus-links";

export const metadata = { title: "Link campuses" };

// One list per institution (0881): each campus's organisation in every product, saved by ID.
export default async function CampusLinksPage() {
  const { db, org } = await requireItOrHead();
  const { data } = await (db as any).schema("public").rpc("campus_links", { p_product: "finance", p_org: org.id });
  return <CampusLinks data={(data ?? null) as CampusLinksData | null} base="/settings/campuses" />;
}
