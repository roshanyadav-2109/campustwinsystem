import { requireHead } from "@/lib/context";
import { PageHeader } from "@/components/ui";

// Settings shell (admissions head): the institution and admission cycles, team and roles, access log, audit trail.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireHead();
  return (
    <div>
      <PageHeader title="Settings" />
      {children}
    </div>
  );
}
