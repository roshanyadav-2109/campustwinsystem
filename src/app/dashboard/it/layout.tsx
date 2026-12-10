import { getItContext } from "@/lib/it";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { SubTabs } from "@/components/settings/sub-tabs";

// The IT area (0970-0972): Issues, the "why can't they see it" checker and tickets to Eternity.
// For the IT coordinator, the head and the main admin only (the database checks every call too).
export default async function ItLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getItContext();
  if (!ctx) {
    return (
      <div>
        <PageHeader title="IT" />
        <EmptyState art="no-access" title="This is for the IT coordinator" hint="The IT coordinator, the head and the main admin see problems and tickets here." />
      </div>
    );
  }
  return (
    <div className="max-w-4xl">
      <PageHeader title="IT" />
      <SubTabs label="IT" items={[
        { href: "/dashboard/it", label: "Issues" },
        { href: "/dashboard/it/check", label: "Why can't they see it" },
        { href: "/dashboard/it/tickets", label: "Tickets to Eternity" },
        ...(ctx.it ? [{ href: "/dashboard/it/gateways", label: "Payment gateways" }] : []),
      ]} />
      {children}
    </div>
  );
}
