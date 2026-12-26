"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { headers } from "next/headers";
import { currentPerson } from "@/lib/auth/second-step";
import { netWhere } from "@/lib/net-where";

type R<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column|statement timeout|canceling statement/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/tests";

export type Kind = "single" | "multi" | "dropdown" | "truefalse" | "number" | "text" | "short" | "long" | "file" | "scale" | "grid";
export type QConfig = { min?: number; max?: number; low?: string; high?: string; rows?: string[] };
export type QuestionIn = { kind: Kind; prompt: string; options: string[]; answer: unknown; marks: number; negative: number; hint?: string | null; feedback?: string | null; required?: boolean; section_title?: string | null; section_note?: string | null; image_url?: string | null; config?: QConfig; pool?: string | null; bank_id?: number | null };
export type TestIn = { subject_id: number; section_ids: number[]; title: string; instructions: string; opens_at: string; closes_at: string; minutes: number; attempts: number; shuffle: boolean; show_answers: string; questions: QuestionIn[];
  shuffle_options?: boolean; one_per_page?: boolean; no_back?: boolean; access_code?: string | null; max_leaves?: number | null; pass_marks?: number | null; pick_count?: number | null; done_message?: string | null;
  kind?: "test" | "survey"; anonymous?: boolean; location_mode?: "off" | "record" | "inside"; zone_ids?: number[]; invigilators?: number[];
  // 0500: pools, proctoring, networks, late entry, results release
  pool_picks?: Record<string, number>; proctor?: boolean; require_fullscreen?: boolean; allowed_ips?: string[]; late_minutes?: number | null; results_mode?: "instant" | "manual";
  susp_review?: number; susp_high?: number; susp_end?: number | null };

export async function saveTest(id: number | null, t: TestIn): Promise<R<number>> {
  if (!t.title.trim()) return { ok: false, error: "Give the test a title." };
  if (!t.section_ids.length) return { ok: false, error: "Choose at least one section." };
  if (!(t.minutes >= 1 && t.minutes <= 600)) return { ok: false, error: "The time limit is 1 to 600 minutes." };
  const imgs = t.questions.map((q) => q.image_url).filter(Boolean) as string[];
  if (imgs.length) {
    const session = await getSession();
    const { tenantPrefixForSchool, urlUnderPrefix } = await import("@/lib/r2");
    const prefix = await tenantPrefixForSchool(session?.schoolId ?? 0);
    if (imgs.some((u) => !urlUnderPrefix(u, prefix) || !u.includes("/tests/"))) return { ok: false, error: "A picture did not upload; add it again." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_test" as never, { p_id: id, p: t } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the test.") };
  revalidatePath(PATH);
  return { ok: true, message: "Test saved.", data: Number(data) };
}
export async function publishTest(id: number, publish: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("publish_test" as never, { p_id: id, p_publish: publish } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true, message: publish ? "Published: students can see it." : "Hidden from students." };
}
// 1142: a practice test (taken again and again, never goes to marks)
export async function setTestPractice(id: number, on: boolean, limit: number | null): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_test_practice" as never, { p_id: id, p_on: on, p_limit: limit } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true };
}
export type TakeQ = { id: number; kind: Kind; prompt: string; options: string[]; order: number[] | null; marks: number; negative: number; hint: string | null; required: boolean; section_title: string | null; section_note: string | null; image_url: string | null; config?: QConfig };
export type Started = { attempt: number; deadline: string; now?: string; title: string; instructions: string | null; answers: Record<string, unknown>; one_per_page: boolean; no_back: boolean;
  max_leaves: number | null; leaves: number; pos: number; count?: number; done_message: string | null; total: number; location_mode?: "off" | "record" | "inside"; questions: TakeQ[];
  proctor?: import("@/components/proctor/live").ProctorInfo;
  room?: boolean };   // 0845: the exam room is on (saves and check-ins go through it; src/lib/exam-room.ts)
export type Where = { lat: number; lng: number; acc: number } | null;
export async function startTest(id: number, code?: string, where?: Where, extra?: { ack?: boolean }): Promise<R<Started> | { ok: false; error: string; needLocation: true } | { ok: false; error: string; needAdmit: true } | { ok: false; error: string; otherDevice: true } | { ok: false; error: string; busy: true }> {
  const h = await headers();
  const device = (h.get("user-agent") ?? "").slice(0, 200) || null;
  // 0820: every test is admitted by this server first: the sign-in, its device and where its network is (Cloudflare data,
  // never the browser's). One attempt stays on one device; a second device is refused and shown to the invigilator.
  const p = await currentPerson();
  if (!p?.sessionId) return { ok: false, error: "Sign in again to take this test." };
  const net = await netWhere();
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const adm = await createAdminClient().rpc("test_admit" as never, { p_user: p.id, p_session: p.sessionId, p_test: id, p_ip: net.ip, p_ua: h.get("user-agent"), p_loc: net.loc } as never);
  if (adm.error) return { ok: false, error: clean(adm.error, "Could not check your device.") };
  const ad = adm.data as { error?: string; room?: boolean } | null;
  if (ad?.error) return { ok: false, error: ad.error };
  const supabase = await createClient();
  const startIt = () => supabase.rpc("start_test" as never, { p_test: id, p_code: code ?? null, p_where: { ...(where ?? {}), ip: net.ip, device, ack: !!extra?.ack } } as never);
  let res: Awaited<ReturnType<typeof startIt>>;
  if (ad?.room) {
    // 0845: an exam with the room on is started a few at a time (src/lib/exam-gate.ts). The wait is invisible to the student
    // (the page keeps showing "Opening the test…"): this keeps asking for a turn for up to ~100 s, then the page asks again quietly.
    const { startPlace, givePlaceBack } = await import("@/lib/exam-gate");
    let place = await startPlace();
    for (let i = 0; place === "busy" && i < 3; i++) place = await startPlace();
    if (place === "busy") return { ok: false, error: "", busy: true };
    try { res = await startIt(); } finally { if (place) await givePlaceBack(place); }
  } else {
    res = await startIt();
  }
  const { data, error } = res;
  if (error) return { ok: false, error: clean(error, "Could not start the test.") };
  const e = data as { error?: string; need_location?: boolean; need_admit?: boolean; other_device?: boolean } | null;
  if (e?.error) return e.other_device ? { ok: false, error: e.error, otherDevice: true } : e.need_location ? { ok: false, error: e.error, needLocation: true } : e.need_admit ? { ok: false, error: e.error, needAdmit: true } : { ok: false, error: e.error };
  return { ok: true, data: (ad?.room ? { ...(data as object), room: true } : data) as never };
}
// 0845: the exam room for a large exam (saves and check-ins batched through Cloudflare; starts let in a few at a time)
export async function setTestRoom(id: number, on: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_test_room" as never, { p_id: id, p_on: on } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true, message: on ? "Exam room on: this exam's saves and check-ins go through the exam room." : "Exam room off." };
}
export async function saveAnswer(attempt: number, question: number, value: unknown): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_test_answer" as never, { p_attempt: attempt, p_question: question, p_value: value ?? null } as never);
  if (error) return { ok: false, error: clean(error, "The answer was not saved.") };
  return { ok: true };
}
export async function submitTest(attempt: number): Promise<R<{ score: number | null; to_mark: number; held?: boolean }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_test" as never, { p_attempt: attempt } as never);
  if (error) return { ok: false, error: clean(error, "Could not submit.") };
  revalidatePath(PATH);
  return { ok: true, data: data as never };
}
export async function markShort(attempt: number, question: number, marks: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_short_answer" as never, { p_attempt: attempt, p_question: question, p_marks: marks } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the marks.") };
  revalidatePath(PATH);
  return { ok: true, message: "Marked." };
}
export async function reviewAttempt(attempt: number) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_attempt" as never, { p_attempt: attempt } as never);
  if (error) return null;
  return data as unknown as { score: number | null; to_mark: number; total: number | null; pass_marks: number | null; leaves: number; answers_shown: boolean; held?: boolean; questions?: { id: number; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; feedback: string | null; image_url: string | null; given: unknown; got: number | null }[] };
}

export async function testAdvance(attempt: number, pos: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("test_advance" as never, { p_attempt: attempt, p_pos: pos } as never);
  if (error) return { ok: false, error: clean(error, "Could not move on.") };
  return { ok: true };
}
export async function reportLeave(attempt: number): Promise<R<{ leaves: number; submitted: boolean; max?: number | null }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("report_test_leave" as never, { p_attempt: attempt } as never);
  if (error) return { ok: false, error: clean(error, "") };
  return { ok: true, data: data as never };
}
export type Summary = { responses: number; average: number | null; highest: number | null; lowest: number | null; passed: number | null; pass_marks: number | null; scores: [number, number][];
  questions: { id: number; kind: string; prompt: string; options: string[]; answer: unknown; marks: number; seen: number; answered: number; full: number; average: number | null; choices: (number | number[])[] | null; common: [string, number][] | null; config?: QConfig }[] };
export async function testSummary(id: number): Promise<Summary | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_summary" as never, { p_test: id } as never);
  if (error) return null;
  return data as unknown as Summary;
}
export async function copyTest(id: number): Promise<R<number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_test" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not copy the test.") };
  revalidatePath(PATH);
  return { ok: true, message: "Copied: change the dates and publish when ready.", data: Number(data) };
}
// a picture for a question (public, unguessable name, under the institution's folder)
export async function signTestImage(contentType: string, size: number): Promise<{ ok: true; uploadUrl: string; url: string } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Only teachers can add pictures." };
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(contentType)) return { ok: false, error: "Add a PNG, JPG, WebP or GIF picture." };
  if (size > 5 * 1024 * 1024) return { ok: false, error: "The picture is over 5 MB." };
  const { tenantPrefixForSchool, presignPut, publicUrl, extFromType } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(session.schoolId)}/tests/${crypto.randomUUID()}.${extFromType(contentType)}`;
  return { ok: true, uploadUrl: await presignPut(key), url: publicUrl(key) };
}

// the student's page checks in: the question on screen, whether the page is in front, where they are
export async function pingTest(attempt: number, pos: number, visible: boolean, where: Where): Promise<{ submitted?: boolean; inside?: boolean | null; dist?: number | null } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_ping" as never, { p_attempt: attempt, p_pos: pos, p_visible: visible, p_lat: where?.lat ?? null, p_lng: where?.lng ?? null, p_acc: where?.acc ?? null } as never);
  if (error) return null;
  return data as never;
}
export async function setInvigilators(testId: number, staff: number[]): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_test_invigilators" as never, { p_test: testId, p_staff: staff } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the invigilators.") };
  revalidatePath(PATH);
  return { ok: true, message: staff.length ? "Invigilators saved; they are told." : "No invigilators." };
}
export type MonitorRow = { student_id: number; student_name: string; roll_no: number | null; section: string; attempt_id: number | null; attempt_no: number | null; status: "not_started" | "in_progress" | "submitted";
  auto_reason: string | null; started_at: string | null; submitted_at: string | null; deadline: string | null; seconds_used: number | null; viewing: number | null; answered: number | null; questions: number | null;
  last_seen: string | null; online: boolean | null; on_page: boolean | null; leaves: number | null; outside_count: number | null; start_inside: boolean | null; start_dist: number | null; inside: boolean | null;
  dist: number | null; accuracy: number | null; lat: number | null; lng: number | null; ip: string | null; device: string | null; score: number | null; total: number | null; attempts: number };
export async function monitorTest(testId: number): Promise<MonitorRow[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("test_monitor" as never, { p_test: testId } as never);
  if (error) return null;
  return data as never;
}
export async function testEvents(attempt: number): Promise<{ at: string; kind: string; data: Record<string, unknown> }[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("test_events" as never, { p_attempt: attempt } as never);
  return (data ?? []) as never;
}
