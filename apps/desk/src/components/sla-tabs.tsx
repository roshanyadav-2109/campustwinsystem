import { Tabs } from "@/components/tabs";

// Sub-pages of the service-level settings (package C).
export function SlaTabs() {
  return (
    <Tabs items={[
      { href: "/settings/sla", label: "Policies and escalation", exact: true },
      { href: "/settings/hours", label: "Working hours" },
      { href: "/settings/holidays", label: "Holidays" },
    ]} />
  );
}
