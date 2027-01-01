import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { getMyChildren } from "@/lib/data/analytics";
import { HostelDesk, type HostelView } from "@/components/operations/operations";
import { WardenPasses, RollCall, Wardens, LateReturns, type PassRow, type LateRow } from "@/components/hostel/passes";
import { FamilyMess, type MyMess, type MenuRow, type SickRow } from "@/components/mess/family-mess";
import type { RatedMeal } from "@/components/mess/rate-meal";
import { FamilyComplaints, FamilyPasses, type ComplaintRow } from "@/components/hostel/family";
import { StaffPasses, StaffRoll, StaffRooms, StaffWardens } from "@/components/hostel/hostel-staff";
import { None } from "@/components/student/record-list";
import { Choice, PageHead, Tabs } from "@/ui/parts";
import type { CouponView } from "@/components/mess/coupons";
import { MessJoin, type MessOptions } from "@/components/mess/join";
import { HostelBooking, type BookingView } from "@/components/hostel/booking";
import { sendToOps } from "@/lib/ops-redirect";
import { attachPeople, type PersonLink } from "@/lib/data/attach-people";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const PASS_COLS = "id, student_id, kind, reason, out_at, back_by, status, decision_note, left_at, returned_at, needs_parent, parent_ok_at";
// hostel passes and allocations are in ops; the student (public) is attached after the read, not embedded
const STUDENT_NAME: PersonLink[] = [{ col: "student_id", as: "student", table: "student", cols: "full_name, photo_path, gender" }];

// Hostel: rooms and beds (office); passes and the nightly roll (warden and office); passes for students and families.
export default async function HostelPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/hostel");
  if (denied) return denied;
  const [session, sp] = await Promise.all([getSession(), searchParams]);
  if (!session) return null;
  const supabase = await createClient();

  // students and families: passes, the mess (menu, skipping a meal, sick meals, bills) and complaints to the warden
  if (session.role === "student" || session.role === "guardian") {
    const kids = session.role === "guardian" ? (await getMyChildren()).map((k) => ({ id: k.id, name: k.full_name })) : session.studentId ? [{ id: session.studentId, name: session.fullName }] : [];
    const messOn = session.school.modules.mess !== false;
    // hostel booking (0909): on by default for colleges and universities; a school only when the office switches it on
    const { data: hb } = await supabase.schema("ops").from("hostel_booking_setting" as never).select("enabled").maybeSingle();
    const bookingOn = hb ? !!(hb as { enabled: boolean }).enabled : session.school.higherEd;
    const tabs: [string, string][] = [["passes", "Passes"], ...(messOn ? [["mess", "Mess"] as [string, string]] : []), ...(bookingOn ? [["booking", "Booking"] as [string, string]] : []), ["complaints", "Complaints"]];
    const asked = one(sp.tab) ?? "passes";
    const tab = tabs.some(([k]) => k === asked) ? asked : "passes";
    const child = kids.find((k) => k.id === Number(one(sp.child))) ?? kids[0];
    const childQ = session.role === "guardian" && child ? `&child=${child.id}` : "";
    const nav = (
      <>
        <Tabs label="Hostel" items={tabs.map(([k, l]) => ({ href: `?tab=${k}${childQ}`, label: l, active: tab === k }))} />
        {tab !== "passes" && kids.length > 1 && <Choice label="Child" items={kids.map((k) => ({ href: `?tab=${tab}&child=${k.id}`, label: k.name, active: k.id === child?.id }))} />}
      </>);
    let body: React.ReactNode;
    if (tab === "mess" && child) {
      const week = Math.min(3, Math.max(0, Math.trunc(Number(one(sp.week)) || 0)));
      const t = today();
      const from = new Date(Date.parse(`${t}T00:00:00Z`) + week * 7 * 86400000).toISOString().slice(0, 10);
      const [{ data: m }, { data: sick }, { data: cp }, { data: rated }] = await Promise.all([
        supabase.rpc("my_mess" as never, { p_student: child.id } as never),
        supabase.schema("ops").from("mess_sick_meal" as never).select("id, from_date, to_date, meals, service, status, created_at").eq("student_id" as never, child.id as never)
          .order("created_at", { ascending: false }).limit(20),
        supabase.rpc("my_mess_coupons" as never, { p_student: child.id } as never),
        session.role === "student" ? supabase.rpc("my_mess_feedback" as never, { p_student: child.id } as never) : Promise.resolve({ data: null }),
      ]);
      const mess = { skips: [], bills: [], plan: null, diet: null, month: null, ...((m ?? {}) as Partial<MyMess>) } as MyMess;
      const { data: menu } = mess.plan ? await supabase.rpc("mess_week_menu" as never, { p_mess: mess.plan.mess_id, p_from: from } as never) : { data: [] };
      if (mess.plan) {
        const coupons = (cp ?? { mess: null }) as unknown as CouponView;
        body = <FamilyMess key={child.id} studentId={child.id} today={t} from={from} week={week} mess={mess} menu={(menu ?? []) as unknown as MenuRow[]} sick={(sick ?? []) as unknown as SickRow[]} coupons={coupons.mess ? coupons : null} childQ={childQ} rated={(rated ?? null) as unknown as RatedMeal[] | null} />;
      } else {
        const { data: opts } = await supabase.rpc("my_mess_options" as never, { p_student: child.id } as never);
        body = <MessJoin key={`j-${child.id}`} studentId={child.id} today={t} options={(opts ?? { messes: [], request: null }) as unknown as MessOptions} />;
      }
    } else if (tab === "booking" && child) {
      const { data } = await supabase.rpc("my_hostel_booking" as never, { p_student: child.id } as never);
      body = <HostelBooking key={`b-${child.id}`} studentId={child.id} isParent={session.role === "guardian"} view={(data ?? { on: false, windows: [], apps: [] }) as unknown as BookingView} />;
    } else if (tab === "complaints" && child) {
      const { data } = await supabase.rpc("my_hostel_complaints" as never, { p_student: child.id } as never);
      body = <FamilyComplaints key={child.id} studentId={child.id} rows={(data ?? []) as unknown as ComplaintRow[]} />;
    } else if (tab === "passes") {
      const { data: raw } = await supabase.schema("ops").from("hostel_pass" as never).select(PASS_COLS).order("out_at", { ascending: false }).limit(50);
      const data = await attachPeople(supabase, (raw ?? []) as Record<string, unknown>[], STUDENT_NAME);
      body = <FamilyPasses kids={kids} isParent={session.role === "guardian"} passes={(data ?? []) as unknown as PassRow[]} />;
    } else {
      body = <None>No student here.</None>;
    }
    return <div><PageHead title="Hostel" />{nav}{body}</div>;
  }

  // Hostel staff (wardens, hostel heads, the office): the hostel desk is in Eternity Operations
  { const v = one(sp.view); sendToOps(session, "hostel", v === "passes" ? "/hostel/passes" : v === "roll" ? "/hostel/roll" : v === "rooms" ? "/hostel/rooms" : "/hostel"); }

  // rooms and occupancy are shown to principal, office and the head (read); naming wardens stays with principal/office
  const isOffice = session.seesAll;
  const managesWardens = !!session.isAdminScope;
  // the hostels this person runs (all of them for the office; their own for a warden)
  const { data: hs } = await supabase.rpc("my_hostels" as never);
  const allHostels = (hs ?? []) as unknown as { id: number; name: string; kind: string; warden: string | null; warden_staff_id: number | null }[];
  const myHostels = allHostels;
  if (!myHostels.length && !isOffice) return <div><PageHead title="Hostel" /><None art="no-access">Only the warden can do this. Your office chooses a warden for each hostel.</None></div>;
  const view = !myHostels.length ? "rooms" : one(sp.view) ?? (isOffice ? "rooms" : "passes");
  const hostelId = Number(one(sp.hostel)) || myHostels[0]?.id || 0;
  const tabs = [...(isOffice ? [["rooms", "Rooms and beds"]] : []), ["passes", "Passes"], ["roll", "Roll call"], ...(managesWardens ? [["wardens", "Wardens"]] : [])];
  const nav = (
    <div className="flex flex-wrap gap-1.5">{tabs.map(([k, l]) => (
      <Link key={k} href={`?view=${k}&hostel=${hostelId}`} className={`rounded-sm border px-2.5 py-1 text-[13px] ${view === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l}</Link>))}
      {(view === "roll" || view === "passes") && myHostels.length > 1 && <span className="ml-2 flex gap-1">{myHostels.map((h) => <Link key={h.id} href={`?view=${view}&hostel=${h.id}`} className={`rounded-sm px-2 py-1 text-[12px] ${h.id === hostelId ? "bg-[#f4f5f5] text-[#2a5ee0]" : "text-ink-700"}`}>{h.name}</Link>)}</span>}
    </div>);
  // the office keeps its own desk (rooms are given out there); wardens, student affairs and the head read and decide here
  const office = session.staffRole === "office";
  let body: React.ReactNode = null;
  if (view === "passes") {
    const [{ data }, { data: late }] = await Promise.all([
      supabase.rpc("hostel_open_passes" as never, { p_hostel: hostelId } as never),
      supabase.rpc("hostel_late_returns" as never, { p_hostel: hostelId } as never),
    ]);
    if (!office) body = <StaffPasses late={(late ?? []) as unknown as LateRow[]} passes={((data ?? []) as unknown as (PassRow & { student_name: string })[]).map((x) => ({ ...x, student: { full_name: x.student_name } }))} />;
    else body = <><LateReturns rows={(late ?? []) as unknown as LateRow[]} />
      <WardenPasses passes={((data ?? []) as unknown as (PassRow & { student_name: string })[]).map((x) => ({ ...x, student: { full_name: x.student_name } }))} /></>;
  } else if (view === "roll") {
    const asked = one(sp.day) ?? "";
    const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today();
    const { data } = await supabase.rpc("hostel_roll_sheet" as never, { p_hostel: hostelId, p_day: day } as never);
    const Roll = office ? RollCall : StaffRoll;
    body = <Roll key={`${hostelId}-${day}`} hostelId={hostelId} day={day} rows={(data ?? []) as unknown as { student_id: number; student_name: string; room: string; status: string | null; on_pass: boolean }[]} />;
  } else if (view === "wardens" && managesWardens) {
    const { data: st } = await supabase.from("staff").select("id, full_name").order("full_name").limit(1000);
    const Named = office ? Wardens : StaffWardens;
    body = <Named hostels={allHostels} staff={((st ?? []) as { id: number; full_name: string }[]).map((x) => ({ id: x.id, name: x.full_name }))} />;
  } else if (isOffice) {
    const [r, a] = await Promise.all([
      supabase.schema("ops").from("hostel_room" as never).select("id, hostel_id, name, beds").order("name").limit(2000),
      supabase.schema("ops").from("hostel_allocation" as never).select("id, room_id, bed_no, student_id").is("to_date", null).limit(5000)
        .then(async (x) => ({ data: await attachPeople(supabase, (x.data ?? []) as Record<string, unknown>[], [{ col: "student_id", as: "student", table: "student", cols: "full_name, admission_no, photo_path, gender" }]) })),
    ]);
    const rooms = (r.data ?? []) as unknown as { id: number; hostel_id: number; name: string; beds: number }[];
    const allocs = (a.data ?? []) as unknown as { id: number; room_id: number; bed_no: number; student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null }[];
    const hostels: HostelView[] = allHostels.map((x) => ({
      id: x.id, name: x.name, kind: x.kind, warden: x.warden, wardenId: x.warden_staff_id,
      rooms: rooms.filter((rm) => rm.hostel_id === x.id).map((rm) => ({ ...rm, beds_taken: allocs.filter((al) => al.room_id === rm.id).map((al) => ({ id: al.id, bed: al.bed_no, name: al.student?.full_name ?? "", adm: al.student?.admission_no ?? "", photo: al.student?.photo_path ?? null, gender: al.student?.gender ?? null })) })),
    }));
    if (!office) body = <StaffRooms hostels={hostels} />;
    else body = <><p className="text-[13px] text-ink-700">{allocs.length}/{rooms.reduce((n, x) => n + x.beds, 0)} beds taken. A bed cannot be given twice; hostel fees are charged in Fees as a fee head.</p><HostelDesk hostels={hostels} canEdit /></>;
  }
  if (!office) return (
    <div>
      <PageHead title="Hostel" />
      <Tabs label="Hostel" items={tabs.map(([k, l]) => ({ href: `?view=${k}&hostel=${hostelId}`, label: l, active: view === k }))} />
      {(view === "roll" || view === "passes") && myHostels.length > 1 && <Choice label="Hostel" items={myHostels.map((h) => ({ href: `?view=${view}&hostel=${h.id}`, label: h.name, active: h.id === hostelId }))} />}
      {body}
    </div>
  );
  return (<div className="space-y-4"><PageHeader title="Hostel" />{nav}{body}</div>);
}
