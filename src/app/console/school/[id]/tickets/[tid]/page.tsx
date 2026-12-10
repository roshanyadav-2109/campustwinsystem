import { notFound } from "next/navigation";
import { consoleCanRead } from "@/lib/support";
import { CsmTicketDetail } from "@/components/console/csm-views";

export default async function CsmSchoolTicketPage({ params }: { params: Promise<{ id: string; tid: string }> }) {
  const { id, tid } = await params;
  const user = await consoleCanRead(Number(id));
  if (!user) notFound();
  return <CsmTicketDetail email={user.email} id={Number(tid) || 0} back={`/console/school/${id}/tickets`} />;
}
