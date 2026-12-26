import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { BookingMsg, Busy, FacilityOpt, MyBooking, MyRequest } from "./shared";
import { BookRoom, MyBookings, MyReports as StaffReports, ReportProblem as StaffReport } from "./facilities-staff";
import { Facts, None, PanelButton } from "@/components/student/record-list";
import { Card, Empty, PageHead } from "@/ui/parts";

// Facilities (Eternity Operations package E, 0320). Staff (teachers, office...): book a room or hall and report problems.
// Students: report problems in the hostel room they are allocated to. Approving bookings and fixing problems happen in
// Eternity Operations (the facilities team); this page only shows the person their own bookings and reports.
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const dayAgo = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString();
const REQ_COLS = "id, title, category, priority, status, location, created_at, done_at";

export default async function FacilitiesPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/facilities");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();

  async function myReports(): Promise<MyRequest[]> {
    const { data } = await supabase.schema("ops").from("maintenance_request" as never).select(REQ_COLS).eq("raised_by" as never, session!.userId as never)
      .order("created_at", { ascending: false }).limit(30);
    const rows = (data ?? []) as unknown as Omit<MyRequest, "log">[];
    if (!rows.length) return [];
    const { data: logs } = await supabase.schema("ops").from("maintenance_log" as never).select("request_id, at, action, note, by_name")
      .in("request_id" as never, rows.map((r) => r.id) as never).order("at").limit(600);
    const byReq = new Map<number, MyRequest["log"]>();
    for (const l of (logs ?? []) as unknown as (MyRequest["log"][number] & { request_id: number })[]) {
      byReq.set(l.request_id, [...(byReq.get(l.request_id) ?? []), { at: l.at, action: l.action, note: l.note, by_name: l.by_name }]);
    }
    return rows.map((r) => ({ ...r, log: byReq.get(r.id) ?? [] }));
  }

  if (session.role === "student") {
    const [{ data: room }, reports] = await Promise.all([supabase.rpc("my_hostel_room" as never), myReports()]);
    const rm = ((room ?? []) as unknown as { room_id: number; room: string; hostel: string }[])[0];
    const fixing = reports.filter((r) => ["new", "assigned", "in_progress", "on_hold"].includes(r.status)).length, confirm = reports.filter((r) => r.status === "done").length;
    return (
      <div>
        <PageHead title="Facilities" />
        {!rm ? <div className="mb-9"><None>You have no hostel room. Problems in classrooms and other places are reported by your teachers or the office.</None></div> : (
          <div className="mb-9 grid items-start gap-4 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]">
            <Card title="Report a problem"><StaffReport facilities={[]} room={{ id: rm.room_id }} /></Card>
            <Card title="My room"><Facts facts={[["Hostel", rm.hostel], ["Room", rm.room], ["Being fixed", fixing || "Nothing"], ["Please confirm", confirm > 0 && `${confirm} fixed`]]} /></Card>
          </div>
        )}
        {(rm || reports.length > 0) && <StaffReports rows={reports} />}
      </div>
    );
  }
  if (!session.staffId) return <Empty art="no-access" icon="access" title="Facilities is for staff and hostel students" />;

  const { data: fac } = await supabase.schema("ops").from("facility" as never).select("id, name, kind, capacity, needs_approval, building, bookable, is_equipment, open_from, open_to")
    .eq("active" as never, true as never).order("name").limit(1000);
  const all = (fac ?? []) as unknown as (FacilityOpt & { bookable: boolean })[];
  const bookable = all.filter((f) => f.bookable);
  const askedFac = Number(one(sp.facility)) || 0;
  const facilityId = bookable.some((f) => f.id === askedFac) ? askedFac : 0;
  const askedDay = one(sp.day) ?? "";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(askedDay) && !Number.isNaN(Date.parse(askedDay)) ? askedDay : today();
  const since = dayAgo();
  const [busyRes, mine, reports] = await Promise.all([
    facilityId ? supabase.rpc("facility_busy" as never, { p_facility: facilityId, p_from: day, p_days: 1 } as never) : Promise.resolve({ data: [] }),
    supabase.schema("ops").from("facility_booking" as never).select("id, series_id, starts_at, ends_at, status, purpose, decision_note, facility:facility_id(name)")
      .eq("by_staff_id" as never, session.staffId as never).gte("ends_at" as never, since as never).order("starts_at").limit(100),
    myReports(),
  ]);
  // messages with the facilities desk on my bookings (1138)
  const bookings = (mine.data ?? []) as unknown as MyBooking[];
  const { data: msgs } = bookings.length ? await supabase.rpc("ops_booking_messages" as never, { p_ids: bookings.map((b) => b.id) } as never) : { data: [] };
  const rows = bookings.map((b) => ({ ...b, messages: ((msgs ?? []) as unknown as BookingMsg[]).filter((m) => m.booking_id === b.id) }));
  return (
    <div>
      <PageHead title="Facilities">
        <PanelButton kind="secondary" label="Report a problem"><StaffReport facilities={all} /></PanelButton>
        <PanelButton label={bookable.some((f) => f.is_equipment) ? "Book a room or equipment" : "Book a room"} icon="new" startOpen={facilityId > 0}><BookRoom facilities={bookable} facilityId={facilityId} day={day} busy={(busyRes.data ?? []) as unknown as Busy[]} /></PanelButton>
      </PageHead>
      <div className="space-y-9">
        <MyBookings rows={rows} />
        <StaffReports rows={reports} />
      </div>
    </div>
  );
}
