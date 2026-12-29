"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// School medical records (0260). The database decides who may do what: the school
// nurse writes the record, the family reads its own child's and adds documents, the
// class teacher and the principal (1171) open the emergency card. These actions only shape the input.

type R = { ok: true } | { ok: false; error: string };
const fail = (error: string): R => ({ ok: false, error });
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const num = (v: unknown) => { const n = Number(v); return v === "" || v == null || !Number.isFinite(n) ? null : n; };
const plain = (e: { code?: string; message?: string } | null, f: string) =>
  e?.code === "P0001" && e.message ? e.message : e?.code === "42501" ? "Only the school nurse can change medical records." : f;

function refresh(studentId?: number) {
  revalidatePath("/dashboard/health-room");
  if (studentId) revalidatePath(`/dashboard/health-room/${studentId}`);
  revalidatePath("/dashboard/health");
}

export type FoundStudent = { id: number; full_name: string; admission_no: string; class_label: string | null };
export async function findStudents(q: string): Promise<FoundStudent[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("medical_find_students" as never, { p_q: txt(q, 60) } as never);
  return (data ?? []) as FoundStudent[];
}

export async function recordVisit(input: { studentId: number; complaint: string; action: string; sentHome: boolean; tellParent: boolean }): Promise<R> {
  const complaint = txt(input.complaint, 200);
  if (!complaint) return fail("Write what the child came in with.");
  const supabase = await createClient();
  const { error } = await supabase.from("health_visit" as never).insert({ student_id: input.studentId, complaint, action_taken: txt(input.action, 300) || null,
    sent_home: !!input.sentHome, tell_parent: !!input.tellParent, recorded_by: (await getSession())?.staffId ?? null } as never);
  if (error) return fail(plain(error, "Could not save the visit."));
  refresh(input.studentId);
  return { ok: true };
}

const KINDS = ["asthma", "diabetes", "epilepsy", "heart", "allergy", "other"];
export async function addCondition(input: { studentId: number; kind: string; name: string; carePlan: string; instruction: string }): Promise<R> {
  if (!KINDS.includes(input.kind)) return fail("Choose the kind of condition.");
  const name = txt(input.name, 80);
  if (name.length < 2) return fail("Name the condition.");
  const supabase = await createClient();
  const { error } = await supabase.from("student_condition" as never).insert({ student_id: input.studentId, kind: input.kind, name,
    care_plan: txt(input.carePlan, 600) || null, emergency_instruction: txt(input.instruction, 300) || null, created_by: (await getSession())?.staffId ?? null } as never);
  if (error) return fail(plain(error, "Could not save the condition."));
  refresh(input.studentId);
  return { ok: true };
}

export async function setConditionActive(id: number, studentId: number, active: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.from("student_condition" as never).update({ active } as never).eq("id", id);
  if (error) return fail(plain(error, "Could not change it."));
  refresh(studentId);
  return { ok: true };
}

export async function addVaccination(input: { studentId: number; vaccine: string; dose: string; givenOn: string; nextDue: string; notes: string }): Promise<R> {
  const vaccine = txt(input.vaccine, 80);
  if (vaccine.length < 2) return fail("Name the vaccine.");
  const supabase = await createClient();
  const { error } = await supabase.from("student_vaccination" as never).insert({ student_id: input.studentId, vaccine, dose: txt(input.dose, 40) || null,
    given_on: date(input.givenOn), next_due: date(input.nextDue), notes: txt(input.notes, 200) || null } as never);
  if (error) return fail(plain(error, "Could not save the vaccination."));
  refresh(input.studentId);
  return { ok: true };
}

export async function addCheckup(input: { studentId: number; checkedOn: string; height: string; weight: string; visionLeft: string; visionRight: string; dental: string; hearing: string; notes: string; doctor: string }): Promise<R> {
  const checkedOn = date(input.checkedOn);
  if (!checkedOn) return fail("Choose the date of the checkup.");
  const height = num(input.height), weight = num(input.weight);
  if (height != null && (height < 40 || height > 230)) return fail("Height is in centimetres (40 to 230).");
  if (weight != null && (weight < 5 || weight > 200)) return fail("Weight is in kilograms (5 to 200).");
  const supabase = await createClient();
  const { error } = await supabase.from("student_checkup" as never).insert({ student_id: input.studentId, checked_on: checkedOn, height_cm: height, weight_kg: weight,
    vision_left: txt(input.visionLeft, 20) || null, vision_right: txt(input.visionRight, 20) || null, dental: txt(input.dental, 120) || null,
    hearing: txt(input.hearing, 120) || null, notes: txt(input.notes, 400) || null, doctor: txt(input.doctor, 80) || null } as never);
  if (error) return fail(plain(error, "Could not save the checkup."));
  refresh(input.studentId);
  return { ok: true };
}

export async function addNote(input: { studentId: number; kind: "note" | "prescription"; body: string; doctor: string }): Promise<R> {
  const body = txt(input.body, 1000);
  if (body.length < 2) return fail("Write the note.");
  const supabase = await createClient();
  const { error } = await supabase.from("student_medical_note" as never).insert({ student_id: input.studentId, kind: input.kind === "prescription" ? "prescription" : "note",
    body, doctor: txt(input.doctor, 80) || null } as never);
  if (error) return fail(plain(error, "Could not save the note."));
  refresh(input.studentId);
  return { ok: true };
}

export async function setFitness(input: { studentId: number; fit: boolean; validUntil: string; note: string }): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.from("student_sports_fitness" as never).upsert({ student_id: input.studentId, fit: !!input.fit, valid_until: date(input.validUntil),
    note: txt(input.note, 200) || null, updated_at: new Date().toISOString() } as never, { onConflict: "student_id" });
  if (error) return fail(plain(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact)."));
  refresh(input.studentId);
  return { ok: true };
}

// ---- documents: the file goes straight to private storage, then is recorded
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
export async function signMedicalUpload(studentId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in again." };
  const ext = FILE_TYPES[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, JPG or PNG file." };
  if (!(size > 0 && size <= 10 * 1048576)) return { ok: false, error: "The file must be under 10 MB." };
  if (!(session.medicalOfficer || (session.effectiveRole === "guardian"))) return { ok: false, error: "Only the school nurse and the family can add medical documents." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(session.schoolId)}/students/${studentId}/medical/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}

export async function addDocument(input: { studentId: number; title: string; key: string; mime: string; size: number }): Promise<R> {
  const title = txt(input.title, 120);
  if (title.length < 2) return fail("Give the document a name, e.g. \"Doctor's certificate\".");
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_medical_document" as never, { p_student: input.studentId, p_title: title, p_key: input.key, p_mime: input.mime, p_size: input.size } as never);
  if (error) return fail(plain(error, "Could not add the document."));
  refresh(input.studentId);
  return { ok: true };
}

export async function documentLink(id: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("medical_document_key" as never, { p_id: id } as never);
  if (!data) return { ok: false, error: "Not available." };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data), 60) };
}

// ---- the emergency card (nurse, family, class teacher, principal); the read is logged in the database
export type EmergencyCard = {
  name: string; class: string | null; admission_no: string | null; blood_group: string | null; allergies: string | null;
  conditions: { name: string; kind: string; instruction: string | null }[];
  emergency_name: string | null; emergency_phone: string | null;
  guardians: { name: string; relation: string | null; phone: string | null }[];
  fitness: { fit: boolean; valid_until: string | null } | null;
};
export async function emergencyCard(studentId: number): Promise<{ ok: true; card: EmergencyCard } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("emergency_card" as never, { p_student: studentId } as never);
  if (error || !data) return { ok: false, error: plain(error, "The emergency card could not be opened.") };
  return { ok: true, card: data as unknown as EmergencyCard };
}
