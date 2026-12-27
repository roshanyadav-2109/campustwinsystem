import { notFound } from "next/navigation";
import { consoleCanRead } from "@/lib/support";
import { csmDomains, csmHealth } from "@/lib/csm";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { DomainsForm, TransferMainAdminForm } from "@/components/console/transfer-main-admin";

// Move the institution's main admin role (0992), for example when the main admin leaves. Needs a reason and an address on the
// institution's official email domains. Logged as "CampusTwin Support: <name>"; the outgoing and incoming main admin and
// every co-admin are told. The institution's own IT coordinator has no way to do this.
export default async function MainAdminTransferPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await consoleCanRead(id);
  if (!user) notFound();
  const h = await csmHealth(user.email, id);
  const domains = h.account_id ? await csmDomains(h.account_id).catch(() => []) : [];
  return (
    <div>
      <ZoneHeader title="Main admin" sub="Move the main admin role to another login of the institution." />
      {h.account_id && <div className="mb-4"><Section flush><DomainsForm school={id} domains={domains} /></Section></div>}
      <Section flush>
        {h.account_id ? <TransferMainAdminForm account={h.account_id} /> : <p className="px-5 py-6 text-[13px] text-cx-muted">{h.error ?? "Not available."}</p>}
      </Section>
    </div>
  );
}
