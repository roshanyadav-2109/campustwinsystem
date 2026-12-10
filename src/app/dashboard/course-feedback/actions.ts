"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// Course feedback (0982). Every write is a database function that checks the person again (student answering for
// themselves; the IQAC or academic office for windows and settings). These checks only give clearer messages.
type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/course-feedback";
const isId = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
const clean = (e: { message?: string; code?: string } | null) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message : "Could not do that just now. Try again in a little while.";

async function rpc(fn: string, args: Record<string, unknown>, ok: string | ((d: unknown) => string)): Promise<R> {
  const s = await getSession();
  if (!s || !s.school.higherEd) return { ok: false, error: "Course feedback is for colleges and universities." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath(PATH, "layout");
  return { ok: true, message: typeof ok === "function" ? ok(data) : ok };
}

export async function submitFeedback(input: { windowId: number; courseId: number; staffId: number; ratings: Record<string, number>; comment: string }): Promise<R> {
  const s = await getSession();
  if (!s || s.role !== "student") return { ok: false, error: "Only students give course feedback." };
  if (!isId(input.windowId) || !isId(input.courseId) || !isId(input.staffId)) return { ok: false, error: "Choose a teacher." };
  const ratings = Object.fromEntries(Object.entries(input.ratings).filter(([k, v]) => /^\d{1,2}$/.test(k) && Number.isInteger(v) && v >= 1 && v <= 5));
  return rpc("cfb_submit", { p_window: input.windowId, p_course: input.courseId, p_staff: input.staffId, p_ratings: ratings, p_comment: input.comment.trim().slice(0, 1000) || null },
    "Thank you. Your answer is in, without your name.");
}

export async function saveSettings(input: { min: number; hallTicket: boolean; questions: string[] }): Promise<R> {
  if (!Number.isInteger(input.min) || input.min < 3 || input.min > 50) return { ok: false, error: "The minimum number of answers is between 3 and 50." };
  const q = input.questions.map((x) => x.trim()).filter(Boolean);
  if (q.length > 30) return { ok: false, error: "At most 30 questions." };
  return rpc("cfb_save_settings", { p_min: input.min, p_hall_ticket: input.hallTicket, p_questions: q }, "Saved. Windows opened from now on use these questions.");
}

export async function saveWindow(input: { id?: number; semesterId?: number; kind?: string; opensAt: string; closesAt: string }): Promise<R> {
  const from = new Date(input.opensAt), to = new Date(input.closesAt);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return { ok: false, error: "Enter when it opens and when it closes." };
  if (to <= from) return { ok: false, error: "It must close after it opens." };
  return rpc("cfb_save_window", { p: { id: input.id ?? null, semester_id: input.semesterId ?? null, kind: input.kind ?? null, opens_at: from.toISOString(), closes_at: to.toISOString() } },
    input.id ? "Saved." : "Made as a draft. Open it when ready.");
}

export async function windowAction(id: number, what: "open" | "refresh" | "close" | "delete" | "remind"): Promise<R> {
  if (!isId(id)) return { ok: false, error: "Choose a window." };
  const fn = { open: "cfb_open_window", refresh: "cfb_refresh_window", close: "cfb_close_window", delete: "cfb_delete_window", remind: "cfb_remind" }[what];
  const say = (d: unknown) => {
    const n = Number(d ?? 0);
    if (what === "open") return `Open. ${n} teacher rating${n === 1 ? "" : "s"} to collect; students see it from its opening time.`;
    if (what === "refresh") return n ? `${n} new rating${n === 1 ? "" : "s"} added from late registrations.` : "Nothing new to add.";
    if (what === "remind") return `Reminder sent to ${n} student${n === 1 ? "" : "s"}.`;
    return what === "close" ? "Closed. Results are ready." : "Deleted.";
  };
  return rpc(fn, { p_id: id }, say);
}

export async function loadComments(windowId: number, courseId: number, staffId: number): Promise<{ ok: true; comments: string[] } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s || !s.school.higherEd) return { ok: false, error: "Course feedback is for colleges and universities." };
  if (!isId(windowId) || !isId(courseId) || !isId(staffId)) return { ok: false, error: "Choose a teacher." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cfb_comments" as never, { p_window: windowId, p_course: courseId, p_staff: staffId } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true, comments: (data ?? []) as unknown as string[] };
}
