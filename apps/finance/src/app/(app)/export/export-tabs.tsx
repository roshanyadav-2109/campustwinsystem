import { Tabs } from "@/components/tabs";

// Export and its ledger mapping (accounting export, 0947).
export function ExportTabs() {
  return <Tabs items={[{ href: "/export", label: "Export", exact: true }, { href: "/export/mapping", label: "Ledger mapping" }]} />;
}
