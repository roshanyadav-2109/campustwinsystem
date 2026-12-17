import { Tabs } from "@/components/tabs";

export function ReportTabs() {
  return <Tabs items={[
    { href: "/reports", label: "Funnel", exact: true },
    { href: "/reports/sources", label: "By source and campaign" },
    { href: "/reports/cohorts", label: "Cohorts" },
    { href: "/reports/counsellors", label: "Counsellors" },
    { href: "/reports/ads", label: "Which ad brought them" },
    { href: "/reports/custom", label: "Make a report" },
  ]} />;
}
