import { createAdminClient } from "@/lib/supabase/admin";
import { Shell } from "@/components/console/shell";
import { Crumbs } from "@/components/console/crumbs";
import { PlatformPanel } from "@/components/console/platform-panel";
import { PanelTitle } from "@/components/console/shell";
import { PanelLink } from "@/components/console/nav-link";
import { SupportHome } from "@/components/console/support-home";
import { getConsoleUser } from "@/lib/support";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  // a support officer never sees the platform pages: each of them shows their own institutions instead (0265)
  const user = await getConsoleUser();
  if (user?.kind === "support") {
    return (
      <Shell panel={<><PanelTitle title="CampusTwin Support" sub={user.name} /><PanelLink href="/console" exact icon="institution" label="My institutions" /><PanelLink href="/console/sales" icon="briefcase" label="Sales" /></>}>
        <SupportHome email={user.email} name={user.name} />
      </Shell>
    );
  }
  const admin = createAdminClient();
  const [{ data: unis }, { data: schools }] = await Promise.all([
    admin.from("university").select("id, name, slug, status").order("name"),
    admin.from("school").select("id, name, slug, status, university_id").order("name"),
  ]);
  const standalone = (schools ?? []).filter((s) => !s.university_id);
  // Every portal address, for the Health section's drill-down.
  const addresses = [
    { slug: "console", name: "Console" },
    ...(unis ?? []).map((u) => ({ slug: u.slug, name: u.name })),
    ...(schools ?? []).map((s) => ({ slug: s.slug, name: s.name })),
  ];
  return (
    <Shell
      panel={
        <PlatformPanel
          universities={(unis ?? []).map((u) => ({ href: `/console/university/${u.id}`, name: u.name, status: u.status ?? "active" }))}
          schools={standalone.map((s) => ({ href: `/console/school/${s.id}`, name: s.name, status: s.status }))}
          addresses={addresses}
        />
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }]} base="/console" zones={{ institutions: "Institutions", new: "New institution", plans: "Plans", accounts: "Accounts", links: "Product links", tickets: "Tickets", closures: "Closures", owners: "Team", "support-officers": "Support officers", health: "Health" }} />}
    >
      {children}
    </Shell>
  );
}
