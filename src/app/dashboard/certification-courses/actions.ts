"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { CcCertData, CcExportRow } from "@/components/cert-courses/types";

// Certification courses the institution runs (0996). The database takes the person from the session and decides every
// permission; these only pass values on. The MOOC side (SWAYAM, NPTEL...) stays under Courses.
export type Done = { ok: true; message?: string; id?: number; text?: string } | { ok: false; error: string };

const clean = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message : `${fallback} Try again; if it keeps failing, ask the office.`;

async function call(fn: string, args: Record<string, unknown>, fallback: string, message?: string): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: clean(error, fallback) };
  revalidatePath("/dashboard/certification-courses", "layout");
  return { ok: true, message, id: typeof data === "number" ? data : undefined, text: typeof data === "string" ? data : undefined };
}

export type CourseInput = {
  title: string; department_id: number | null; coordinator_id: number | null; description: string; hours: string; mode: string; starts_on: string; ends_on: string;
  schedule_note: string; apply_by: string; seats: string; programme_ids: number[]; year_nos: number[]; fee: string; credits: string; approval: string;
  min_attendance: string; pass_marks: string; max_marks: string; cert_text: string;
};
export async function saveCourse(id: number | null, p: CourseInput) { return call("cc_save_course", { p_id: id, p }, "Could not save the course.", "Saved."); }
export async function setStatus(course: number, status: "draft" | "open" | "closed") {
  return call("cc_set_status", { p_course: course, p_status: status }, "Could not change the course.", status === "open" ? "Open for applications." : status === "closed" ? "Closed." : "Back to draft.");
}
export async function deleteCourse(course: number) { return call("cc_delete_course", { p_course: course }, "Could not remove the course.", "Removed."); }

export async function applyFor(course: number) {
  const r = await call("cc_apply", { p_course: course }, "Could not apply.");
  if (!r.ok) return r;
  return { ...r, message: r.text === "enrolled" ? "You are in." : r.text === "waitlist" ? "The course is full: you are on the waiting list." : "Applied. The coordinator will decide." };
}
export async function addStudent(course: number, student: number) {
  const r = await call("cc_apply", { p_course: course, p_student: student }, "Could not add the student.");
  return r.ok ? { ...r, message: r.text === "waitlist" ? "Added to the waiting list (the course is full)." : "Added." } : r;
}
export async function withdraw(enrolment: number) { return call("cc_withdraw", { p_enrolment: enrolment }, "Could not withdraw.", "Withdrawn."); }
export async function decide(enrolment: number, approve: boolean, note: string) {
  return call("cc_decide", { p_enrolment: enrolment, p_approve: approve, p_note: note || null }, "Could not save the decision.", approve ? "Accepted." : "Not accepted.");
}

export async function saveSession(id: number | null, course: number, on: string, topic: string, hours: string) {
  return call("cc_save_session", { p_id: id, p_course: course, p_on: on, p_topic: topic, p_hours: hours.trim() === "" ? null : Number(hours) }, "Could not save the session.", "Session saved.");
}
export async function deleteSession(id: number) { return call("cc_delete_session", { p_session: id }, "Could not remove the session.", "Removed."); }
export async function markAttendance(session: number, present: number[]) { return call("cc_mark_attendance", { p_session: session, p_present: present }, "Could not save attendance.", "Attendance saved."); }
export async function saveMarks(course: number, rows: { enrolment_id: number; marks: string }[]) {
  return call("cc_save_marks", { p_course: course, p_rows: rows.map((r) => ({ enrolment_id: r.enrolment_id, marks: r.marks.trim() === "" ? null : Number(r.marks) })) }, "Could not save the marks.", "Marks saved.");
}
export async function finishCourse(course: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cc_finish" as never, { p_course: course } as never);
  if (error) return { ok: false, error: clean(error, "Could not finish the course.") };
  revalidatePath("/dashboard/certification-courses", "layout");
  const d = data as unknown as { passed: number; failed: number; waiting: number };
  return { ok: true, message: `${d.passed} passed, ${d.failed} not passed${d.waiting ? `, ${d.waiting} waiting for attendance or marks` : ""}.` };
}
export async function revokeCertificate(cert: number, reason: string) { return call("cc_revoke_certificate", { p_cert: cert, p_reason: reason }, "Could not withdraw the certificate.", "Certificate withdrawn."); }

export async function findStudents(course: number, q: string): Promise<{ id: number; name: string; admission_no: string }[]> {
  const { data } = await (await createClient()).rpc("cc_find_students" as never, { p_course: course, p_q: q } as never);
  return (data ?? []) as unknown as { id: number; name: string; admission_no: string }[];
}
export async function certificateData(cert: number): Promise<{ ok: true; data: CcCertData } | { ok: false; error: string }> {
  const { data } = await (await createClient()).rpc("cc_certificate_data" as never, { p_cert: cert } as never);
  if (!data) return { ok: false, error: "This certificate is not available." };
  return { ok: true, data: data as unknown as CcCertData };
}
export async function exportRows(): Promise<{ ok: true; rows: CcExportRow[] } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("cc_export" as never);
  if (error || !data) return { ok: false, error: "You cannot download this list." };
  return { ok: true, rows: data as unknown as CcExportRow[] };
}
