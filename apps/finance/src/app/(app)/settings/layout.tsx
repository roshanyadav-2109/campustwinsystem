import { requireItOrHead } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// The owner and Finance Heads see every tab. The IT coordinator (0973) sees the technical ones only; every other settings page
// checks the owner / Finance Head itself.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireItOrHead();
  const full = ctx.isOwner || ctx.isHead;
  return (
    <div>
      <PageHeader title="Settings" sub={ctx.org.name} />
      <Tabs items={full ? [
        { href: "/settings", label: "Organisation and GST", exact: true },
        { href: "/settings/roles", label: "People and roles" },
        { href: "/settings/approvals", label: "Approval rules" },
        { href: "/settings/branding", label: "Branding" },
        { href: "/settings/billing", label: "Billing" },
        { href: "/settings/developer", label: "Developer" },
        { href: "/settings/linked", label: "Linked products" },
        { href: "/settings/campuses", label: "Campus links" },
        { href: "/export/mapping", label: "Accounting export" },
        { href: "/settings/admins", label: "Main admin" },
      ] : [
        { href: "/settings/roles", label: "People and roles" },
        { href: "/settings/developer", label: "Developer" },
        { href: "/settings/campuses", label: "Campus links" },
      ]} />
      {children}
    </div>
  );
}
