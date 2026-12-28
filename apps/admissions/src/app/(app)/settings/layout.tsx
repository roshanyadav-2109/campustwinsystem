import { requireHead } from "@/lib/context";
import { PageHeader } from "@/components/ui";
import { Tabs } from "@/components/tabs";

// Settings shell (admissions head): the institution and admission cycles, team and roles, access log, audit trail.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireHead();
  return (
    <div>
      <PageHeader title="Settings" />
      <Tabs items={[
        { href: "/settings/institution", label: "Institution" },
        { href: "/settings/sessions", label: "Sessions" },
        { href: "/settings/fees", label: "Fees" },
        { href: "/settings/offers", label: "Offers" },
        { href: "/settings/channels", label: "Messages and links" },
        { href: "/settings/connectors", label: "Connect your accounts" },
        { href: "/settings/team", label: "Team and roles" },
        { href: "/settings/developer", label: "Developer" },
        { href: "/settings/access-log", label: "Access log" },
        { href: "/settings/audit", label: "Audit trail" },
      ]} />
      {children}
    </div>
  );
}
