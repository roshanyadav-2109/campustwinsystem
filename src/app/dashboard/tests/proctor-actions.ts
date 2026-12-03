"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { currentPerson } from "@/lib/auth/second-step";
import { netWhere } from "@/lib/net-where";

// Online exams with proctoring (0500-0502): admission (network + named device, read by this server), the invigilator's
// live view and actions, results release, marks, the question bank, file answers, exam-cell online exams.
type R<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 200 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/tests";

/** The server (not the browser) tells the database this sign-in's network address; the device is the sign-in's own. */
export async function admitTest(testId: number): Promise<R<{ ip: string | null; allowed: boolean; device: string; registered: boolean }>> {
  const p = await currentPerson();
  if (!p?.sessionId) return { ok: false, error: "Sign in again to take this exam." };
  const h = await headers();
  const net = await netWhere();
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { data, error } = await createAdminClient().rpc("test_admit" as never, { p_user: p.id, p_session: p.sessionId, p_test: testId, p_ip: net.ip, p_ua: h.get("user-agent"), p_loc: net.loc } as never);
  if (error) return { ok: false, error: clean(error, "Could not check your network.") };
  const d = data as { error?: string; ip: string | null; allowed: boolean; device: string; registered: boolean };
  if (d.error) return { ok: false, error: d.error };
  return { ok: true, data: d };
}

export type Rules = { proctor: boolean; fullscreen: boolean; ip_rules: boolean; late_minutes: number | null; held: boolean; exam: boolean };
export type ProctorRow = { student_id: number; student_name: string; roll_no: number | null; section: string; attempt_id: number | null; status: "not_started" | "in_progress" | "submitted"; auto_reason: string | null;
  started_at: string | null; deadline: string | null; answered: number | null; questions: number | null; last_seen: string | null; online: boolean | null; on_page: boolean | null; leaves: number | null;
  score: number | null; total: number | null; suspicion: number | null; level: "ok" | "review" | "high" | null; flags: Record<string, number> | null; device_name: string | null; ip_last: string | null;
  ip_ok: boolean | null; takeovers: number | null; extra_minutes: number | null; warn_text: string | null; warn_at: string | null; warn_seen_at: string | null; end_reason: string | null;
  reviewed_at: string | null; review_note: string | null; fullscreen: boolean | null; ack_at: string | null;
  // 0820: where the device is (network from Cloudflare + GPS), the first device, and a refused second device waiting
  second_tries?: number | null; here?: Place | null; first?: Place | null; waiting?: (Place & { verdict?: string; dist_m?: number; same_net?: boolean; mismatch_km?: number; at?: string }) | null };
export type Place = { ip?: string; net?: string; asn?: number; isp?: string; country?: string; region?: string; city?: string; postal?: string; tz?: string; ilat?: number; ilng?: number;
  lat?: number; lng?: number; acc?: number; device_name?: string };
export type ProctorView = { rules: { proctor: boolean; fullscreen: boolean; allowed_ips: string[]; late_minutes: number | null; review: number; high: number; end: number | null; results_mode: string; released_at: string | null; exam: boolean; opens_at: string; closes_at: string };
  can_act: boolean; rows: ProctorRow[] };
export async function proctorMonitor(testId: number): Promise<ProctorView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("proctor_monitor" as never, { p_test: testId } as never);
  return error ? null : (data as unknown as ProctorView);
}
export type ProctorEvent = { at: string; kind: string; data: Record<string, unknown>; weight: number; staff: string | null };
export async function proctorEvents(attempt: number): Promise<ProctorEvent[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("proctor_events" as never, { p_attempt: attempt } as never);
  return (data ?? []) as unknown as ProctorEvent[];
}
export async function proctorAction(attempt: number, action: "warn" | "add_time" | "end" | "review" | "allow_switch", minutes: number | null, text: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("proctor_action" as never, { p_attempt: attempt, p_action: action, p_minutes: minutes, p_text: text } as never);
  if (error) return { ok: false, error: clean(error, "Could not do that.") };
  return { ok: true, message: action === "warn" ? "Warning sent: the student sees it now." : action === "add_time" ? "Time added." : action === "end" ? "Attempt ended and submitted." : action === "allow_switch" ? "Switch allowed: the test goes on on the new device; the old one is locked out." : "Marked as reviewed." };
}

/** One more attempt for one student (illness, power or network failure); 0634. Reason required, logged, student told. */
export async function grantRetake(testId: number, studentId: number, reason: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("grant_test_retake" as never, { p_test: testId, p_student: studentId, p_reason: reason, p_until: null } as never);
  if (error) return { ok: false, error: clean(error, "Could not allow the retake.") };
  return { ok: true, message: "Retake allowed: the student can start once more within 3 days." };
}

export async function releaseResults(testId: number, release: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_test_results" as never, { p_test: testId, p_release: release } as never);
  if (error) return { ok: false, error: clean(error, "Could not change the release.") };
  revalidatePath(PATH);
  return { ok: true, message: release ? "Results released: students see their scores." : "Results held again." };
}
export async function sendMarks(testId: number, typeId: number | null, max: number | null, name: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_send_marks" as never, { p_test: testId, p_type: typeId, p_max: max, p_name: name || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not send the marks.") };
  revalidatePath(PATH);
  const d = data as { marks: number; assessments: number };
  return { ok: true, message: `${d.marks} marks written into ${d.assessments} marks list${d.assessments === 1 ? "" : "s"} (students who did not submit are marked absent).` };
}

// ---------------- question bank
export type BankQ = { id: number; topic: string | null; difficulty: string | null; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; negative: number;
  config: Record<string, unknown>; hint: string | null; feedback: string | null; image_url: string | null; archived: boolean; used: number };
export async function bankList(subjectId: number, archived = false): Promise<BankQ[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bank_list" as never, { p_subject: subjectId, p_archived: archived } as never);
  return error ? null : (data as unknown as BankQ[]);
}
export async function bankSave(id: number | null, q: Record<string, unknown>): Promise<R<number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bank_save" as never, { p_id: id, p: q } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the question.") };
  return { ok: true, message: "Saved to the bank.", data: Number(data) };
}
export async function bankArchive(id: number, archived: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("bank_archive" as never, { p_id: id, p_archived: archived } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  return { ok: true, message: archived ? "Put away (kept for tests that used it)." : "Back in the bank." };
}
export async function bankFromTest(testId: number, topic: string): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bank_from_test" as never, { p_test: testId, p_topic: topic || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not add to the bank.") };
  return { ok: true, message: `${Number(data)} question${Number(data) === 1 ? "" : "s"} added to the subject's bank.` };
}

// ---------------- file answers (the existing private file store; no new storage)
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export async function signAnswerFile(attempt: number, question: number, contentType: string, size: number): Promise<{ ok: true; uploadUrl: string; key: string } | { ok: false; error: string }> {
  const ext = FILE_TYPES[contentType];
  if (!ext) return { ok: false, error: "Add a PDF or a picture (PNG, JPG, WebP)." };
  if (!(size > 0 && size <= 10 * 1024 * 1024)) return { ok: false, error: "The file must be up to 10 MB." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_file_slot" as never, { p_attempt: attempt, p_question: question } as never);
  if (error) return { ok: false, error: clean(error, "Could not prepare the upload.") };
  const key = `${String(data)}${crypto.randomUUID()}.${ext}`;
  const { presignPrivatePut } = await import("@/lib/r2");
  return { ok: true, uploadUrl: await presignPrivatePut(key), key };
}
export async function saveAnswerFile(attempt: number, question: number, key: string, name: string): Promise<R> {
  const { headPrivate } = await import("@/lib/r2");
  const h = await headPrivate(key);
  if (!h) return { ok: false, error: "The file did not upload; add it again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_test_file" as never, { p_attempt: attempt, p_question: question, p_key: key, p_name: name, p_size: h.size, p_type: h.contentType.split(";")[0] } as never);
  if (error) return { ok: false, error: clean(error, "The file was not saved.") };
  return { ok: true, message: "File saved." };
}
export async function answerFileLink(attempt: number, question: number): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_file_key" as never, { p_attempt: attempt, p_question: question } as never);
  const f = data as { key?: string; name?: string } | null;
  if (error || !f?.key) return null;
  const { presignGetNamed } = await import("@/lib/r2");
  return presignGetNamed(f.key, f.name ?? "answer", false, 300);
}

// ---------------- exam-cell online exams
export async function createOnlineExam(paperId: number): Promise<R<number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_online_exam" as never, { p_paper: paperId } as never);
  if (error) return { ok: false, error: clean(error, "Could not make the online exam.") };
  revalidatePath("/dashboard/exam-cell/online");
  return { ok: true, message: "Online exam made: add the questions, then publish.", data: Number(data) };
}
