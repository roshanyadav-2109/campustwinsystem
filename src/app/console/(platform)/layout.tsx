import { createAdminClient } from "@/lib/supabase/admin";
import { Shell } from "@/components/console/shell";
import { Crumbs } from "@/components/console/crumbs";
import { PlatformPanel } from "@/components/console/platform-panel";
import { getConsoleUser } from "@/lib/support";

// The platform pages. The panel shows only what this person may open (1001); every page checks again on the server.
// Institution names in the panel link to their workspaces, so only Owner and Admin (every institution) get them; Customer
// success and Onboarding see their own institutions on the home page.
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const user = await getConsoleUser();
  const perms = user?.perms ?? [];
  const all = perms.includes("inst.all");
  const admin = createAdminClient();
  const [{ data: unis }, { data: schools }] = all || perms.includes("health")
    ? await Promise.all([
        admin.from("university").select("id, name, slug, status").order("name"),
        admin.from("school").select("id, name, slug, status, university_id").order("name"),
      ])
    : [{ data: [] }, { data: [] }];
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
          perms={perms}
          universities={all ? (unis ?? []).map((u) => ({ href: `/console/university/${u.id}`, name: u.name, status: u.status ?? "active" })) : []}
          schools={all ? standalone.map((s) => ({ href: `/console/school/${s.id}`, name: s.name, status: s.status })) : []}
          addresses={perms.includes("health") ? addresses : []}
        />
      }
      crumbs={<Crumbs trail={[{ label: "Console", href: "/console" }]} base="/console" zones={{ institutions: "Institutions", features: "Features", new: "New institution", plans: "Plans", accounts: "Accounts", links: "Product links", tickets: "Tickets", closures: "Closures", team: "Team", health: "Health" }} />}
    >
      {children}
    </Shell>
  );
}
