import { guardTab } from "@/lib/access";
import { getLateRule } from "@/lib/data/fees";
import { LateFeeCard } from "@/components/fees/fees-plan";

export default async function LateFeePage() {
  // each page guards itself too, not only through the layout
  const denied = await guardTab("/dashboard/settings/fees");
  if (denied) return denied;
  return <div className="max-w-4xl"><LateFeeCard rule={await getLateRule()} /></div>;
}
