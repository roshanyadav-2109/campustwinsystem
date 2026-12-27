import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/empty";
import { EventDesk } from "@/components/calendar/event-desk";
import type { EventReport, Guest } from "@/app/dashboard/calendar/sign-up-actions";

// One event with a sign-up (1112), for the person who runs it and those who keep the calendar.
export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const denied = await guardTab("/dashboard/calendar");
  if (denied) return denied;
  const id = Number((await params).id);
  const supabase = await createClient();
  const [{ data: report }, { data: people }, { data: signUps }] = Number.isInteger(id) && id > 0
    ? await Promise.all([supabase.rpc("event_report" as never, { p_event: id } as never), supabase.rpc("event_people" as never, { p_event: id } as never), supabase.rpc("event_sign_ups" as never)])
    : [{ data: null }, { data: null }, { data: null }];
  if (!report) return <EmptyState art="no-access" title="Only the person who runs this event sees this page" />;
  const r = report as unknown as EventReport;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const signed = (signUps as unknown as Record<string, { people: { reg: number | null; student_id: number }[] }> | null)?.[String(id)]?.people ?? [];
  const studentOf = Object.fromEntries(signed.filter((p) => p.reg).map((p) => [p.reg!, p.student_id]));
  return <EventDesk id={id} report={r} people={(people ?? []) as unknown as Guest[]} studentOf={studentOf} begun={r.from <= today} />;
}
