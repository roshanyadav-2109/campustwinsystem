import { requireSettingsShell } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Settings shell for the foundation pages (team and roles, billing, access log, audit trail). Institution and tax details
// live at /office/settings; other packages' settings pages put their own line in the sidebar from their nav-<pkg>.ts.
const ALL = [
  { href: "/office/settings", label: "Institution and tax" },
  { href: "/settings/team", label: "Team and roles" },
  { href: "/settings/billing", label: "Billing" },
  { href: "/settings/access-log", label: "Access log" },
  { href: "/settings/audit", label: "Audit trail" },
  { href: "/settings/linked", label: "Linked products" },
];

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // the IT coordinator with no Alumni role (0977) sees only Team and roles; every page also guards itself
  const ctx = await requireSettingsShell();
  return (
    <div>
      <PageHeader title="Settings" sub={ctx.org.name} />
      <Tabs items={ctx.itOnly ? ALL.filter((t) => t.href === "/settings/team") : ALL} />
      {children}
    </div>
  );
}
