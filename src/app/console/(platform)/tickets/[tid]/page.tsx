import { requirePerm } from "@/lib/support";
import { CsmTicketDetail } from "@/components/console/csm-views";

// A ticket from an account with no CampusTwin campus (a product-only institution), for the console owners.
export default async function PlatformTicketPage({ params }: { params: Promise<{ tid: string }> }) {
  const u = await requirePerm("tickets.all", "tickets.assigned");
  return <CsmTicketDetail email={u.email} id={Number((await params).tid) || 0} back="/console/tickets" />;
}
