"use client";
// Course discussion: every call goes from the browser straight to the database (the user's own sign-in; the database
// functions check the institution and the board), so a busy board does not spend the website's request allowance.
import { createClient } from "@/lib/supabase/client";

let client: ReturnType<typeof createClient> | null = null;
const db = () => (client ??= createClient());
const say = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : f);
async function call<T>(name: string, args: Record<string, unknown>, fail: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const { data, error } = (await db().rpc(name as never, args as never)) as unknown as { data: T; error: { message: string; code?: string } | null };
  return error ? { ok: false, error: say(error, fail) } : { ok: true, data };
}

export type Board = { semester_id: number; course_id: number; code: string; name: string; role: string; threads: number; unanswered: number; flagged: number };
export type ThreadRow = { id: number; title: string; snippet: string; kind: string; week: number | null; tags: string[]; author: string; section_only: boolean; pinned: boolean;
  closed: boolean; hidden: boolean; locked_until: string | null; reply_count: number; upvotes: number; answered: boolean; accepted: boolean; mine: boolean; voted: boolean;
  flags: number; last_activity_at: string; created_at: string };
export type Reply = { id: number; body: string | null; author: string; author_staff?: number | null; author_student?: number | null; staff: boolean; mine: boolean; hidden: boolean; hidden_reason: string | null; student_id: number | null;
  upvotes: number; voted: boolean; accepted: boolean; created_at: string };
export type ThreadView = { id: number; semester_id: number; course_id: number; course: string; title: string; body: string; kind: string; week: number | null; tags: string[];
  author: string; author_staff?: number | null; author_student?: number | null; mine: boolean; anonymous: boolean; section_only: boolean; student_id: number | null; pinned: boolean; closed: boolean; hidden: boolean; hidden_reason: string | null;
  locked_until: string | null; locked: boolean; upvotes: number; accepted_reply_id: number | null; voted: boolean; created_at: string; role: string;
  can_accept: boolean; can_moderate: boolean; can_reply: boolean; flags: { id: number; reply_id: number | null; reason: string; at: string }[]; replies: Reply[]; replies_held: number };
export type QueueRow = { thread_id: number; course_id: number; course_code: string; title: string; kind: string; why: string; created_at: string };

export const myBoards = () => call<Board[]>("my_course_boards", {}, "Could not load your courses.");
export const boardQueue = () => call<QueueRow[]>("board_queue", {}, "Could not load the queue.");
export const listThreads = (sem: number, course: number, filter: string, week: number | null, q: string, offset: number) =>
  call<ThreadRow[]>("course_threads", { p_semester: sem, p_course: course, p_filter: filter, p_week: week, p_tag: null, p_q: q || null, p_offset: offset }, "Could not load the threads.");
export const similar = (sem: number, course: number, title: string) =>
  call<{ id: number; title: string; answered: boolean; reply_count: number }[]>("similar_threads", { p_semester: sem, p_course: course, p_title: title }, "");
export const viewThread = (id: number) => call<ThreadView>("thread_view", { p_thread: id }, "Could not open the thread.");
export const postThread = (a: { sem: number; course: number; title: string; body: string; kind: string; week: number | null; tags: string[]; sectionOnly: boolean }) =>
  call<number>("post_thread", { p_semester: a.sem, p_course: a.course, p_title: a.title, p_body: a.body, p_kind: a.kind, p_week: a.week, p_tags: a.tags, p_anonymous: false, p_section_only: a.sectionOnly }, "Could not post.");
export const postReply = (thread: number, body: string) => call<number>("post_reply", { p_thread: thread, p_body: body, p_anonymous: false }, "Could not reply.");
export const acceptReply = (reply: number) => call<boolean>("accept_reply", { p_reply: reply }, "Could not mark the answer.");
export const vote = (thread: number | null, reply: number | null) => call<boolean>("board_vote", { p_thread: thread, p_reply: reply }, "Could not upvote.");
export const moderate = (thread: number | null, reply: number | null, action: string, reason?: string, until?: string | null) =>
  call<null>("moderate_post", { p_thread: thread, p_reply: reply, p_action: action, p_reason: reason ?? null, p_until: until ?? null }, "Could not change it.");
export const flag = (thread: number, reply: number | null, reason: string) => call<null>("flag_post", { p_thread: thread, p_reply: reply, p_reason: reason }, "Could not report it.");
export const setTa = (sem: number, course: number, student: number, on: boolean) => call<null>("set_course_ta", { p_semester: sem, p_course: course, p_student: student, p_on: on }, "Could not change the TA.");
export const courseTas = (sem: number, course: number) => call<{ student_id: number; name: string; admission_no: string | null }[]>("course_tas", { p_semester: sem, p_course: course }, "");
