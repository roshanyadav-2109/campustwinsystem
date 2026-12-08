"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// CBCS registration depth (0470): waiting lists, overrides with reasons, rules, add/drop window, pay to confirm,
// open electives, and credits from SWAYAM / MOOCs. The database checks every permission again.
type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/courses";
const clean = (e: { message: string; code?: string } | null, f: string) =>
  e && (e.code === "P0001" || (e.message.length < 200 && !/violates|function|relation|column|permission/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`;
async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  return supabase.rpc(fn as never, args as never);
}
async function higherEd() {
  const s = await getSession();
  return !!s?.school.higherEd;
}

// ---------- students ----------
export async function joinWaitlist(semesterId: number, studentId: number, pcId: number): Promise<R> {
  const { data, error } = await rpc("join_waitlist", { p_semester: semesterId, p_student: studentId, p_pc: pcId });
  if (error) return { ok: false, error: clean(error, "Could not join the waiting list.") };
  revalidatePath(PATH);
  return { ok: true, message: `You are number ${Number(data)} on the waiting list. You are registered automatically when a seat frees.` };
}
export async function leaveWaitlist(id: number): Promise<R> {
  const { error } = await rpc("leave_waitlist", { p_id: id });
  if (error) return { ok: false, error: clean(error, "Could not leave the waiting list.") };
  revalidatePath(PATH);
  return { ok: true, message: "Removed from the waiting list." };
}

const PROOF: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
export async function signCreditCertificate(studentId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const ext = PROOF[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, JPG or PNG." };
  if (size > 10 * 1024 * 1024) return { ok: false, error: "The file is over 10 MB." };
  const session = await getSession();
  if (!session?.school.higherEd) return { ok: false, error: "External credits are for colleges and universities." };
  // only the student themself (or their family) or the registration desk may upload for this student
  const supabase = await createClient();
  const own = session.role === "student" ? session.studentId === studentId : false;
  if (!own) {
    const { data } = await supabase.rpc("cbcs_settings" as never);
    if (!(data as { can_edit?: boolean } | null)?.can_edit) return { ok: false, error: "You don't have permission for this. Open Who to contact to see who handles it." };
  }
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(session.schoolId)}/students/${studentId}/credits/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}
export type ExternalInput = { platform: string; courseName: string; provider: string; courseCode: string; credits: string; grade: string; completedOn: string; fileKey: string | null;
  registrationId?: number | null };   // 0870: the registered outside course this reports (the 10-argument function links it)
export async function submitExternalCredit(studentId: number, f: ExternalInput): Promise<R> {
  const credits = Number(f.credits);
  if (!Number.isFinite(credits) || credits <= 0) return { ok: false, error: "Give the credits." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.completedOn)) return { ok: false, error: "Give the date the course was completed." };
  const { error } = await rpc("submit_external_credit", { p_student: studentId, p_platform: f.platform, p_course_name: f.courseName, p_provider: f.provider, p_course_code: f.courseCode,
    p_credits: credits, p_grade: f.grade, p_completed_on: f.completedOn, p_file_key: f.fileKey, ...(f.registrationId ? { p_registration: f.registrationId } : {}) });
  if (error) return { ok: false, error: clean(error, "Could not send the credits.") };
  revalidatePath(PATH);
  return { ok: true, message: "Sent to the office for approval." };
}
// the office records a course for a student (by admission number); the certificate can be seen at the desk
export async function recordExternalCreditFor(admissionNo: string, f: ExternalInput): Promise<R> {
  const supabase = await createClient();
  const { data: st } = await supabase.from("student").select("id").eq("admission_no", admissionNo.trim()).maybeSingle();
  if (!st) return { ok: false, error: "No student with that admission number." };
  return submitExternalCredit(st.id, f);
}
export async function withdrawExternalCredit(id: number): Promise<R> {
  const { error } = await rpc("withdraw_external_credit", { p_id: id });
  if (error) return { ok: false, error: clean(error, "Could not withdraw it.") };
  revalidatePath(PATH);
  return { ok: true, message: "Withdrawn." };
}
export async function creditCertificateLink(id: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const { data } = await rpc("external_credit_file_key", { p_id: id });
  if (!data) return { ok: false, error: "No certificate to open." };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data)) };
}

// ---------- the registration desk ----------
export async function moveWaitlist(id: number, place: number, reason: string): Promise<R> {
  const { error } = await rpc("move_waitlist_entry", { p_id: id, p_place: place, p_reason: reason });
  if (error) return { ok: false, error: clean(error, "Could not move.") };
  revalidatePath(PATH);
  return { ok: true, message: `Moved to place ${place}.` };
}
export async function removeWaitlist(id: number, reason: string): Promise<R> {
  const { error } = await rpc("remove_waitlist_entry", { p_id: id, p_reason: reason });
  if (error) return { ok: false, error: clean(error, "Could not remove.") };
  revalidatePath(PATH);
  return { ok: true, message: "Removed from the waiting list." };
}
export async function promoteWaitlist(id: number, reason: string): Promise<R> {
  const { data, error } = await rpc("promote_waitlist_entry", { p_id: id, p_reason: reason });
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath(PATH);
  return { ok: true, message: String(data ?? "").startsWith("registered;") ? `Registered (${String(data).slice(12)}).` : "Registered over the seat limit." };
}
export async function registerWithOverride(semesterId: number, admissionNo: string, pcId: number, reason: string, kinds: string[]): Promise<R> {
  const supabase = await createClient();
  const { data: st } = await supabase.from("student").select("id").eq("admission_no", admissionNo.trim()).maybeSingle();
  if (!st) return { ok: false, error: "No student with that admission number." };
  const { data, error } = await supabase.rpc("register_course_override" as never, { p_semester: semesterId, p_student: st.id, p_pc: pcId, p_reason: reason, p_kinds: kinds } as never);
  if (error) return { ok: false, error: clean(error, "Could not register.") };
  revalidatePath(PATH);
  return { ok: true, message: String(data ?? "").startsWith("registered;") ? `Registered; ${String(data).slice(12)}.` : "Registered. The override and its reason are recorded." };
}
export async function releaseUnpaid(semesterId: number): Promise<R> {
  const { data, error } = await rpc("release_unpaid_registrations", { p_semester: semesterId });
  if (error) return { ok: false, error: clean(error, "Could not release seats.") };
  revalidatePath(PATH);
  return { ok: true, message: `${Number(data ?? 0)} unpaid seat${Number(data) === 1 ? "" : "s"} released; waiting lists moved.` };
}
export async function saveCbcsRules(f: { clash: string; pay: boolean; perCredit: string; payDays: string; oeOtherDept: boolean }): Promise<R> {
  if (!(await higherEd())) return { ok: false, error: "These rules are for colleges and universities." };
  const per = f.perCredit.trim() === "" ? null : Number(f.perCredit);
  if (per != null && !Number.isFinite(per)) return { ok: false, error: "Check the fee per credit." };
  const { error } = await rpc("set_cbcs_settings", { p_clash_mode: f.clash, p_pay_to_confirm: f.pay, p_fee_per_credit: per, p_pay_days: Number(f.payDays) || 7, p_oe_other_dept: f.oeOtherDept });
  if (error) return { ok: false, error: clean(error, "Could not save the rules.") };
  revalidatePath(PATH);
  return { ok: true, message: "Rules saved." };
}
export async function saveAddDrop(semesterId: number, opens: string, closes: string, reason: string): Promise<R> {
  const { error } = await rpc("set_add_drop_window", { p_semester: semesterId, p_opens: opens || null, p_closes: closes || null, p_reason: reason });
  if (error) return { ok: false, error: clean(error, "Could not save the dates.") };
  revalidatePath(PATH);
  return { ok: true, message: "Add and drop dates saved." };
}
export async function saveCourseFee(pcId: number, fee: string): Promise<R> {
  const v = fee.trim() === "" ? null : Number(fee);
  if (v != null && !Number.isFinite(v)) return { ok: false, error: "Check the fee." };
  const { error } = await rpc("set_course_fee", { p_pc: pcId, p_fee: v });
  if (error) return { ok: false, error: clean(error, "Could not save the fee.") };
  revalidatePath(PATH);
  return { ok: true, message: "Fee saved." };
}
export async function offerOpenElective(courseId: number, programmes: number[], semesterNo: number, group: string, seats: string): Promise<R> {
  const s = seats.trim() === "" ? null : Number(seats);
  const { data, error } = await rpc("offer_open_elective", { p_course: courseId, p_programmes: programmes, p_semester_no: semesterNo, p_group: group, p_seats: s });
  if (error) return { ok: false, error: clean(error, "Could not offer the course.") };
  revalidatePath(PATH);
  return { ok: true, message: `Offered to ${Number(data ?? 0)} programme${Number(data) === 1 ? "" : "s"}${Number(data) < programmes.length ? " (the others already had it)" : ""}.` };
}
export async function savePrereqGrade(courseId: number, needsId: number, minPoint: string): Promise<R> {
  const v = minPoint.trim() === "" ? null : Number(minPoint);
  if (v != null && !Number.isFinite(v)) return { ok: false, error: "Check the grade point." };
  const { error } = await rpc("save_course_prerequisite", { p_course: courseId, p_needs: needsId, p_kind: "passed", p_min_point: v });
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  revalidatePath(PATH);
  return { ok: true, message: v == null ? "Minimum grade removed." : `Minimum grade point ${v} saved.` };
}
export async function decideExternalCredit(id: number, approve: boolean, note: string): Promise<R> {
  const { error } = await rpc("decide_external_credit", { p_id: id, p_approve: approve, p_note: note || null });
  if (error) return { ok: false, error: clean(error, "Could not save the decision.") };
  revalidatePath(PATH);
  return { ok: true, message: approve ? "Approved; the credits now count." : "Not approved; the student is told why." };
}
export type AbcRow = { apaar_id: string | null; admission_no: string; university_reg_no: string | null; student_name: string; programme: string | null; course_code: string; course_name: string;
  credits: number; grade: string | null; grade_point: number | null; earned_on: string; source: string };
export async function abcExport(from: string, to: string): Promise<{ ok: true; rows: AbcRow[] } | { ok: false; error: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { ok: false, error: "Choose the dates." };
  const { data, error } = await rpc("abc_credit_export", { p_from: from, p_to: to });
  if (error) return { ok: false, error: clean(error, "Could not build the list.") };
  return { ok: true, rows: (data ?? []) as unknown as AbcRow[] };
}
