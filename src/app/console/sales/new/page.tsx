import { redirect } from "next/navigation";
import { can, getConsoleUser } from "@/lib/support";
import * as S from "@/lib/sales";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { NewLeadForm } from "@/components/console/sales-forms";

export default async function NewLeadPage() {
  const u = await getConsoleUser();
  if (!u) redirect("/console");
  const off = can(u, "sales.all") ? await S.officers(u.email) : { officers: [] };
  return (
    <div>
      <ZoneHeader title="New lead" sub="For anyone you reach yourself. Leads from the website form arrive on their own." />
      <Section><NewLeadForm officers={off.officers ?? []} isOwner={can(u, "sales.all")} /></Section>
    </div>
  );
}
