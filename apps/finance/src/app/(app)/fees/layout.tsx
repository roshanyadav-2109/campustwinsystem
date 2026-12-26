import { feeCtx, feeEdition } from "@/lib/fees";
import { FeeTabs } from "@/components/fee-tabs";

export default async function FeesLayout({ children }: { children: React.ReactNode }) {
  const { caps, fs, org } = await feeCtx("read");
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
    // 0863: transport / hostel / mess from Operations, opening dues; fee letters and refund policy for colleges and universities
    const ed = caps.all ? await feeEdition(org.id) : null;
    if (caps.setup && ed && ed.campuses > 0) tabs.push(["/fees/extras", "Transport and hostel"]);
    if (caps.setup) tabs.push(["/fees/opening", "Opening dues"]);
    if (caps.all && ed?.higher_ed) tabs.push(["/fees/letters", "Fee letters"], ["/fees/refund-policy", "Refund policy"], ["/fees/clearance", "Clearance"]);
    // 0864: online payments from families (CampusTwin) and the institution's own gateways
    if (caps.all) tabs.push(["/fees/online", "Online payments"]);
    if (caps.setup) tabs.push(["/fees/gateways", "Payment gateways"]);
    if (caps.all) tabs.push(["/fees/reports", "Reports"]);
  }
  // 1085, 1086: also where CampusTwin still keeps the fees and these books have no fee set-up of their own
  if (caps.all || caps.collect) tabs.splice(1, 0, ["/fees/proofs", "Payment proofs"]);
  if (caps.all || caps.setup || caps.approve) tabs.push(["/fees/own-dates", "Own instalment dates"]);
  return <div><FeeTabs tabs={tabs} />{children}</div>;
}
