import { feeCtx } from "@/lib/fees";
import { FeeTabs } from "@/components/fee-tabs";

export default async function FeesLayout({ children }: { children: React.ReactNode }) {
  const { caps, fs } = await feeCtx("read");
  const tabs: [string, string][] = [["/fees", "Overview"]];
  if (fs) {
    if (caps.collect) tabs.push(["/fees/collect", "Collect"], ["/fees/receipts", "Receipts"]);
    tabs.push(["/fees/payers", "Payers"]);
    if (caps.all) tabs.push(["/fees/defaulters", "Defaulters"], ["/fees/reminders", "Reminders"]);
    if (caps.setup) tabs.push(["/fees/cheques", "Cheques"]);
    if (caps.all || caps.collect) tabs.push(["/fees/adjustments", "Refunds and waivers"]);
    if (caps.all) tabs.push(["/fees/concession-approvals", "Concession approvals"]);
    if (caps.collect) tabs.push(["/fees/day-close", "Day close"]);
    if (caps.setup) tabs.push(["/fees/years", "Years and plans"], ["/fees/structures", "Fee structures"], ["/fees/rules", "Concessions and fines"], ["/fees/demands", "Demand runs"]);
    if (caps.all) tabs.push(["/fees/reports", "Reports"]);
  }
  return <div><FeeTabs tabs={tabs} />{children}</div>;
}
