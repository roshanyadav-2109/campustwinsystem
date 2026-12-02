import { MedicineDesk, FamilyMedicines, type DueDose, type MedicineRow, type DoseRow } from "@/components/front-desk/medicines";
import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { getMyChildren } from "@/lib/data/analytics";
import { opsStaffIn } from "@/lib/ops-redirect";
import { opsUrl } from "@/lib/ops-link";
import { redirect } from "next/navigation";
import { attachPeople } from "@/lib/data/attach-people";
import { VisitorsDesk, GatePassDesk, HealthDesk, FamilyFrontDesk, type VisitorRow, type PassRow, type HealthRow, type PickupRow } from "@/components/front-desk/front-desk";

type SP = Promise<Record<string, string | string[] | undefined>>;
const startOfTodayIST = () => { const d = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); return `${d}T00:00:00+05:30`; };

// Front desk: visitors, early pick-up (gate passes) and the health room.
export default async function FrontDeskPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/front-desk");
  if (denied) return denied;
  const session = await getSession();
  const supabase = await createClient();
  const passSel = "id, student_id, reason, pickup_name, pickup_relation, pickup_phone, leave_at, status, decision_note, left_at, created_at, pickup_check";
  // gate passes are in ops; the student (public) is attached after the read, not embedded
  const withStudent = (r: { data: unknown }) => attachPeople(supabase, (r.data ?? []) as Record<string, unknown>[], [{ col: "student_id", as: "student", table: "student", cols: "full_name, admission_no" }]).then((data) => ({ data }));
  const healthSel = "id, student_id, visited_at, complaint, action_taken, sent_home, student:student_id(full_name)";

  if (session?.role === "guardian" || session?.role === "student") {
    const kids = session.role === "guardian" ? (await getMyChildren()).map((k) => ({ id: k.id, name: k.full_name })) : [];
    const [passes, visits, meds, doses, pickups] = await Promise.all([
      supabase.schema("ops").from("gate_pass" as never).select(passSel).order("leave_at", { ascending: false }).limit(50).then(withStudent),
      supabase.from("health_visit" as never).select(healthSel).order("visited_at", { ascending: false }).limit(50),
      supabase.from("student_medicine" as never).select("id, student_id, medicine, dose, times, from_date, to_date, instructions, doctor, status").eq("status", "active").order("from_date", { ascending: false }).limit(50),
      supabase.from("medicine_dose" as never).select("id, medicine_id, due_on, due_at, status, note, given_at").order("given_at", { ascending: false }).limit(50),
      supabase.schema("ops").from("pickup_person" as never).select("id, student_id, name, relation, phone").eq("active" as never, true as never).order("created_at").limit(100),
    ]);
    return (
      <div className="space-y-4">
        <PageHeader title="Pick-up and medicines" description="Ask the school for an early pick-up, or ask the school to give your child a medicine. Health room visits and the full health record are under Health record." />
        <FamilyFrontDesk kids={kids} pickups={session.role === "guardian" ? ((pickups.data ?? []) as unknown as PickupRow[]) : null} passes={(passes.data ?? []) as unknown as PassRow[]} visits={(visits.data ?? []) as unknown as HealthRow[]} />
        {session.role === "guardian" && <FamilyMedicines kids={kids} active={(meds.data ?? []) as unknown as MedicineRow[]} doses={(doses.data ?? []) as unknown as DoseRow[]} />}
      </div>
    );
  }

  const sp = await searchParams;
  // early pick-ups and medicines are for schools; colleges and universities keep visitors and the health room
  const schoolOnly = !session?.school.higherEd;
  // Front desk staff with Eternity Operations: visitors and gate passes are there; the health room and medicines stay here
  const inOps = opsStaffIn(session, "front_desk");
  const askedView = Array.isArray(sp.view) ? sp.view[0] : sp.view;
  const asked = askedView ?? (inOps ? "health" : "visitors");
  const view = !schoolOnly && (asked === "passes" || asked === "medicines") ? "visitors" : asked;
  if (inOps && view !== "health" && view !== "medicines") redirect(opsUrl(view === "passes" ? "/front-desk/passes" : "/front-desk", session!.school.slug));
  const tab = (v: string, label: string) => inOps && (v === "visitors" || v === "passes")
    ? <a href={opsUrl(v === "passes" ? "/front-desk/passes" : "/front-desk", session!.school.slug)} title="Opens Eternity Operations" className="rounded-sm border border-hair bg-white px-2.5 py-1 text-[13px] text-ink-700 hover:bg-panel">{label} ↗</a>
    : <Link href={`?view=${v}`} className={`rounded-sm border px-2.5 py-1 text-[13px] ${view === v ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700 hover:bg-panel"}`}>{label}</Link>;
  let body;
  if (view === "passes") {
    const { data } = await supabase.schema("ops").from("gate_pass" as never).select(passSel).gte("leave_at", new Date(Date.now() - 7 * 86400000).toISOString()).order("leave_at", { ascending: false }).limit(500).then(withStudent);
    body = <GatePassDesk passes={(data ?? []) as unknown as PassRow[]} />;
  } else if (view === "medicines") {
    const [{ data: due }, { data: active }] = await Promise.all([
      supabase.rpc("medicine_due" as never),
      supabase.from("student_medicine" as never).select("id, student_id, medicine, dose, times, from_date, to_date, instructions, doctor, status, student:student_id(full_name)").eq("status", "active").gte("to_date", new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10)).order("to_date").limit(300),
    ]);
    body = <MedicineDesk due={(due ?? []) as unknown as DueDose[]} active={(active ?? []) as unknown as MedicineRow[]} />;
  } else if (view === "health") {
    const { data } = await supabase.from("health_visit" as never).select(healthSel).gte("visited_at", new Date(Date.now() - 30 * 86400000).toISOString()).order("visited_at", { ascending: false }).limit(500);
    body = <HealthDesk visits={(data ?? []) as unknown as HealthRow[]} />;
  } else if (session?.navRole === "management") {
    // management sees who came and went, not phone or ID details (owner, 1 Dec 2026; Ops 0426 opsg_visitors_brief_all)
    const { data } = await supabase.rpc("opsg_visitors_brief_all" as never, { p_from: startOfTodayIST() } as never);
    const rows = (data ?? []) as unknown as VisitorRow[];
    const t0 = new Date(startOfTodayIST()).getTime();
    body = <VisitorsDesk today={rows.filter((v) => new Date(v.in_at).getTime() >= t0)} stillIn={rows.filter((v) => new Date(v.in_at).getTime() < t0)} />;
  } else {
    const [today, open] = await Promise.all([
      supabase.schema("ops").from("visitor" as never).select("id, name, phone, purpose, meeting, badge_no, in_at, out_at").gte("in_at", startOfTodayIST()).order("in_at", { ascending: false }).limit(500),
      supabase.schema("ops").from("visitor" as never).select("id, name, phone, purpose, meeting, badge_no, in_at, out_at").is("out_at", null).lt("in_at", startOfTodayIST()).limit(100),
    ]);
    body = <VisitorsDesk today={(today.data ?? []) as unknown as VisitorRow[]} stillIn={(open.data ?? []) as unknown as VisitorRow[]} />;
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Front desk" description={schoolOnly ? "Visitors in and out, early pick-ups and the health room. Parents are told about pick-ups, health visits and medicines given." : "Visitors in and out, and the health room."} />
      <div className="flex gap-1.5">{tab("visitors", "Visitors")}{schoolOnly && tab("passes", "Gate passes")}{tab("health", "Health room")}{schoolOnly && tab("medicines", "Medicines")}</div>
      {body}
    </div>
  );
}
