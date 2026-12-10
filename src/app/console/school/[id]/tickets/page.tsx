import { notFound } from "next/navigation";
import { consoleCanRead } from "@/lib/support";
import { csmTickets } from "@/lib/csm";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { CsmTicketList } from "@/components/console/csm-views";

// Tickets this institution raised to Eternity (0972).
export default async function CsmSchoolTicketsPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await consoleCanRead(id);
  if (!user) notFound();
  const rows = (await csmTickets(user.email)).filter((r) => r.school_id === id);
  return (
    <div>
      <ZoneHeader title="Tickets" sub="Raised by the institution's IT coordinator, head or main admin." />
      <Section flush>
        <CsmTicketList rows={rows} showInstitution={false} hrefFor={(r) => `/console/school/${id}/tickets/${r.id}`} />
      </Section>
    </div>
  );
}
