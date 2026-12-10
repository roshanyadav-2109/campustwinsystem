import { requireSettingsShell } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Settings shell for the foundation pages (team and roles, billing, access log, audit trail). Institution details
// live at /office/settings; other packages' settings pages put their own line in the sidebar from their nav-<pkg>.ts.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // the IT coordinator with no Placement role (0978) sees Institution and Team and roles only; every page guards itself
  const ctx = await requireSettingsShell();
  return (
    <div>
      <PageHeader title="Settings" sub={ctx.org.name} />
      <Tabs items={[...([
        { href: "/office/settings", label: "Institution" },
        { href: "/settings/team", label: "Team and roles" },
        { href: "/settings/billing", label: "Billing" },
        { href: "/settings/access-log", label: "Access log" },
        { href: "/settings/audit", label: "Audit trail" },
        { href: "/settings/linked", label: "Linked products" },
        { href: "/settings/web-address", label: "Web address" },
      ]).filter((t) => !ctx.itOnly || ["/office/settings", "/settings/team"].includes(t.href))]} />
      {children}
    </div>
  );
}
