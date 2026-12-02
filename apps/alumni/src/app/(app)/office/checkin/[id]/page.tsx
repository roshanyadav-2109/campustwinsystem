import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, btnGhost } from "@/components/ui";
import { EventCheckin } from "@/components/event-checkin";

export const metadata = { title: "Check-in" };

export default async function CheckinPage({ params }: { params: Promise<{ id: string }> }) {
  const { db } = await requireSetUp();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const { data: mgr } = await loose(db).rpc("event_meeting_info", { p_event: id });
  if (!mgr) redirect("/events");
  const { data: e } = await loose(db).from("event").select("title, starts_at").eq("id", id).maybeSingle();
  if (!e) notFound();
  return (
    <div className="max-w-2xl">
      <PageHeader title={`Check-in: ${e.title}`} keep sub={fmtWhen(e.starts_at)}><Link href={`/office/events/${id}`} className={btnGhost}>Back to event</Link></PageHeader>
      <EventCheckin eventId={id} />
    </div>
  );
}
