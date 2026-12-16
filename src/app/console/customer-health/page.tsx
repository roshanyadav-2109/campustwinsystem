import { requirePerm } from "@/lib/support";
import { HealthList } from "@/components/console/health-list";

export const metadata = { title: "Customers at risk" };

export default async function AtRiskPage() {
  const u = await requirePerm("cust.health");
  return <HealthList email={u.email} risk />;
}
