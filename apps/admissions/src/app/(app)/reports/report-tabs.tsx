import { Tabs } from "@/components/tabs";

export function ReportTabs() {
  return <Tabs items={[
    { href: "/reports", label: "Overview", exact: true },
    { href: "/reports/sources", label: "Sources" },
    { href: "/reports/cohorts", label: "Weeks" },
    { href: "/reports/counsellors", label: "Counsellors" },
    { href: "/reports/ads", label: "Ads" },
    { href: "/reports/custom", label: "Make a report" },
  ]} />;
}
