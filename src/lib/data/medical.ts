import "server-only";
import { createClient } from "@/lib/supabase/server";

// School medical records (0260): read through database functions that check who
// is asking and write every read of a full record to the access log.

export type MedicalRecord = {
  student: { id: number; name: string; class: string | null; blood_group: string | null; allergies: string | null; medical_notes: string | null; emergency_name: string | null; emergency_phone: string | null };
  conditions: { id: number; kind: string; name: string; care_plan: string | null; emergency_instruction: string | null; active: boolean; created_at: string }[];
  vaccinations: { id: number; vaccine: string; dose: string | null; given_on: string | null; next_due: string | null; notes: string | null }[];
  checkups: { id: number; checked_on: string; height_cm: number | null; weight_kg: number | null; bmi: number | null; vision_left: string | null; vision_right: string | null; dental: string | null; hearing: string | null; notes: string | null; doctor: string | null }[];
  notes: { id: number; noted_on: string; kind: "note" | "prescription"; body: string; doctor: string | null }[];
  documents: { id: number; title: string; mime: string; size: number | null; uploaded_at: string }[];
  fitness: { fit: boolean; valid_until: string | null; note: string | null } | null;
  visits: { visited_at: string; complaint: string; action_taken: string | null; sent_home: boolean }[];
  medicines: { id: number; medicine: string; dose: string; times: string[]; from: string; to: string; status: string; doctor: string | null }[];
};

export async function getMedicalRecord(studentId: number): Promise<{ ok: true; record: MedicalRecord } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("medical_record" as never, { p_student: studentId } as never);
  if (error || !data) return { ok: false, error: error?.code === "P0001" && error.message ? error.message : "This record could not be opened." };
  return { ok: true, record: data as unknown as MedicalRecord };
}

export type HealthRoomToday = {
  visits_today: number; sent_home_today: number; medicines_due: number; care_plans: number; checkups_due: number; vaccines_due: number; fitness_expiring: number;
  today: { at: string; student_id: number; name: string; class: string | null; complaint: string; action: string | null; sent_home: boolean }[];
  plans: { student_id: number; name: string; class: string | null; conditions: string }[];
};

export async function getHealthRoomToday(): Promise<HealthRoomToday | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("health_room_today" as never);
  return error || !data ? null : (data as unknown as HealthRoomToday);
}

export type CarePlan = { student_id: number; student_name: string; class_label: string | null; blood_group: string | null; allergies: string | null; plans: { name: string; instruction: string | null }[] };

/** The class teacher's view: only the emergency care plans of their own class. */
export async function getClassCarePlans(): Promise<CarePlan[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("class_care_plans" as never);
  return ((data ?? []) as CarePlan[]).map((r) => ({ ...r, student_id: Number(r.student_id) }));
}

export type MedicalSummary = { students: number; with_conditions: number; visits_month: number; sent_home_month: number; checked_this_year: number; vaccines_due: number; has_nurse: boolean };
export async function getMedicalSummary(): Promise<MedicalSummary | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("medical_summary" as never);
  return error || !data ? null : (data as unknown as MedicalSummary);
}

export const CONDITION_KINDS: [string, string][] = [["asthma", "Asthma"], ["diabetes", "Diabetes"], ["epilepsy", "Epilepsy / seizures"], ["heart", "Heart condition"], ["allergy", "Allergy"], ["other", "Other"]];
