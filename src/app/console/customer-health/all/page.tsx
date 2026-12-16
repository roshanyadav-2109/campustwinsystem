import { requirePerm } from "@/lib/support";
import { HealthList } from "@/components/console/health-list";

export const metadata = { title: "Customer health" };

export default async function AllHealthPage() {
  const u = await requirePerm("cust.health");
  return <HealthList email={u.email} risk={false} />;
}
