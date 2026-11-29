import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { HealthRoomHome } from "@/components/medical/health-room-home";
import { MedicineDesk, type DueDose, type MedicineRow } from "@/components/front-desk/medicines";

const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

// The school nurse's health room (0260, schools only): today, find a student, record a visit, medicines due.
export default async function HealthRoomPage() {
  const denied = await guardTab("/dashboard/health-room");
  if (denied) return denied;
  const supabase = await createClient();
  const today = todayIST();
  const [{ data: due }, { data: active }] = await Promise.all([
    supabase.rpc("medicine_due" as never),
    supabase.from("student_medicine" as never).select("id, student_id, medicine, dose, times, from_date, to_date, instructions, doctor, status, student:student_id(full_name)").eq("status", "active").gte("to_date", today).order("to_date").limit(300),
  ]);
  return (
    <div>
      <PageHeader title="Health room" description="Visits, care plans, checkups and medicines. Only you, as the school nurse, see full medical records." />
      <HealthRoomHome />
      <section id="medicines" className="mt-6">
        <h2 className="mb-2 text-[15px] font-semibold text-ink-900">Medicines today</h2>
        <MedicineDesk due={(due ?? []) as unknown as DueDose[]} active={(active ?? []) as unknown as MedicineRow[]} />
      </section>
    </div>
  );
}
