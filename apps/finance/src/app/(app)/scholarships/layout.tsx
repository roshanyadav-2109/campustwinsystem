import { scholarCtx } from "@/lib/scholarships";
import { FeeTabs } from "@/components/fee-tabs";

export default async function ScholarshipsLayout({ children }: { children: React.ReactNode }) {
  await scholarCtx("all");
  const tabs: [string, string][] = [
    ["/scholarships", "Schemes"], ["/scholarships/applications", "Applications"], ["/scholarships/payouts", "Payouts"],
    ["/scholarships/renewals", "Renewals"], ["/scholarships/government", "Government"], ["/scholarships/portals", "Portal dates"], ["/scholarships/sponsors", "Sponsors"], ["/scholarships/reports", "Reports"],
  ];
  return <div><FeeTabs tabs={tabs} />{children}</div>;
}
