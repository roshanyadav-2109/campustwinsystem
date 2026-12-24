import { guardTab } from "@/lib/access";

// Fee settings: what is charged, when, who pays less, and what happens when a bill is late. Collecting money stays on the Fees page.
// Each part draws its own title and the row of parts (FeesHead).
export default async function FeeSettingsLayout({ children }: { children: React.ReactNode }) {
  const denied = await guardTab("/dashboard/settings/fees");
  return denied ?? <>{children}</>;
}
