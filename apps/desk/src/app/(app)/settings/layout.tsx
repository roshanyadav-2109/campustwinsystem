import { requireSettingsShell } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Settings shell. Other packages' settings pages (types, forms, teams, SLA, committees, developer, email) put their own
// line in the sidebar from their nav-<pkg>.ts (group "Organisation"), so these tabs are only the foundation pages.
const ALL = [
  { href: "/settings", label: "Help page", exact: true },
  { href: "/settings/roles", label: "People and roles" },
  { href: "/settings/branding", label: "Branding" },
  { href: "/settings/billing", label: "Billing" },
  { href: "/settings/access-log", label: "Access log" },
  { href: "/settings/linked", label: "Linked products" },
  { href: "/settings/campuses", label: "Campus links" },
  { href: "/settings/admins", label: "Main admin" },
  { href: "/settings/group", label: "Group" },
];
// the IT coordinator with no Desk role (0976) sees only the tabs they may use; every page also guards itself
const IT_TABS = ["/settings/roles", "/settings/campuses"];

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireSettingsShell();
  return (
    <div>
      <PageHeader title="Settings" sub={ctx.org.name} />
      <Tabs items={ctx.itOnly ? ALL.filter((t) => IT_TABS.includes(t.href)) : ALL} />
      {children}
    </div>
  );
}
