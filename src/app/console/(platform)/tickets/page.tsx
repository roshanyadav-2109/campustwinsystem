import { redirect } from "next/navigation";
import { getConsoleUser } from "@/lib/support";
import { csmTickets } from "@/lib/csm";
import { ZoneHeader } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { CsmTicketList } from "@/components/console/csm-views";

// Every institution's tickets to Eternity (0972), for the console owners. Support officers see theirs on their home.
export default async function TicketsQueuePage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const u = await getConsoleUser();
  if (u?.kind !== "owner") redirect("/console");
  const all = (await searchParams).all === "1";
  const rows = await csmTickets(u.email, all ? null : "active");
  return (
    <div>
      <ZoneHeader title="Tickets" sub={all ? "All tickets." : "Tickets not resolved yet."} />
      <p className="mb-3 text-[13px]"><a href={all ? "/console/tickets" : "/console/tickets?all=1"} className="text-[#0b57d0] hover:underline">{all ? "Only open ones" : "Show resolved too"}</a></p>
      <Section flush>
        <CsmTicketList rows={rows} hrefFor={(r) => (r.school_id ? `/console/school/${r.school_id}/tickets/${r.id}` : `/console/tickets/${r.id}`)} />
      </Section>
    </div>
  );
}
