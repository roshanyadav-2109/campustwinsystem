import { requireItOrAdmin } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // HR admins see their tabs; the IT coordinator (0974) only the technical ones. Each other page checks HR admin itself.
  const ctx = await requireItOrAdmin();
  const head = ctx.isOwner || ctx.isHrHead;
  const tabs = !ctx.isAdmin ? [
    { href: "/settings/roles", label: "Roles" },
    { href: "/settings/developer", label: "Developer" },
    { href: "/settings/campuses", label: "Campus links" },
  ] : [
    { href: "/settings/branding", label: "Branding and year" },
    { href: "/settings/locations", label: "Locations" },
    { href: "/settings/roles", label: "Roles" },
    ...(head ? [{ href: "/settings/billing", label: "Billing" }, { href: "/settings/payments", label: "Salary payments" }, { href: "/settings/access-log", label: "Access log" }, { href: "/settings/data-protection", label: "Data protection" }, { href: "/settings/directory", label: "Directory sync" }, { href: "/settings/meetings", label: "Interview calendar" }, { href: "/settings/developer", label: "Developer" }, { href: "/settings/linked", label: "Linked products" }, { href: "/settings/campuses", label: "Campus links" }, { href: "/settings/admins", label: "Main admin" }, { href: "/settings/group", label: "Group" }] : []),
  ];
  return (
    <div>
      <PageHeader title="Settings" sub={ctx.brand.name} />
      <Tabs items={tabs} />
      {children}
    </div>
  );
}
