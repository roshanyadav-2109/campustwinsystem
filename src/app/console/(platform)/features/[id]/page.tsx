import { notFound } from "next/navigation";
import { can, requirePerm } from "@/lib/support";
import { featureTree } from "@/lib/console/features";
import { FeatureSwitchboard } from "@/components/console/feature-tree";

export const metadata = { title: "Features" };

export default async function InstitutionFeatures({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ place?: string }> }) {
  const u = await requirePerm("features.view");
  const { id } = await params, { place } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const tree = await featureTree(u.email, id);
  if (!tree) notFound();
  return <FeatureSwitchboard account={id} tree={tree} startPlace={place} canChange={can(u, "features.manage")} />;
}
