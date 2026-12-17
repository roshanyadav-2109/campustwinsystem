import { Tabs } from "@/components/tabs";

export function ReportTabs() {
  return <Tabs items={[
    { href: "/reports", label: "From enquiry to admission", exact: true },
    { href: "/reports/sources", label: "By source" },
    { href: "/reports/cohorts", label: "By intake month" },
    { href: "/reports/counsellors", label: "Counsellors" },
    { href: "/reports/ads", label: "Which ad brought them" },
    { href: "/reports/custom", label: "Make a report" },
  ]} />;
}
