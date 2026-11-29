"use client";
// TALK (the college or university community forum): every call goes from the browser straight to the database with the
// user's own sign-in; the database functions (0243) resolve the caller's TALK from their institution and check everything,
// so a busy forum does not spend the website's request allowance.
import { createClient } from "@/lib/supabase/client";

let client: ReturnType<typeof createClient> | null = null;
const db = () => (client ??= createClient());
const say = (e: { message: string; code?: string } | null, f: string) =>
  (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : f);
async function call<T>(name: string, args: Record<string, unknown>, fail: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const { data, error } = (await db().rpc(name as never, args as never)) as unknown as { data: T; error: { message: string; code?: string } | null };
  return error ? { ok: false, error: say(error, fail) } : { ok: true, data };
}

export type Tag = { id: number; name: string; campus_id: number | null };
export type Category = { id: number; name: string; staff_only: boolean; answers: boolean; threads: number };
export type Campus = { id: number; tag_id: number; name: string; mine: boolean };
export type Home = {
  space: { id: number; name: string; description: string; color: string | null; university: boolean };
  me: { allowed: boolean; reason: string; kind: "staff" | "student" | null; can_post: boolean; moderator: boolean; admin: boolean; campus_id: number | null };
  categories: Category[];
  campuses: Campus[];
  tags: { id: number; name: string; n: number }[];
};
export type ThreadRow = {
  id: number; title: string; snippet: string; category_id: number; category: string; author: string; author_role: string; author_campus: string | null;
  tags: Tag[]; pinned: boolean; locked: boolean; hidden: boolean; reply_count: number; upvotes: number; accepted: boolean; mine: boolean; voted: boolean;
  flags: number; last_activity_at: string; created_at: string;
};
export type Reply = {
  id: number; body: string; author: string; author_role: string; author_campus: string | null; mine: boolean; hidden: boolean; hidden_reason: string | null;
  upvotes: number; voted: boolean; accepted: boolean; created_at: string;
};
export type ThreadView = {
  id: number; title: string; body: string; category_id: number; category: string; answers: boolean; author: string; author_role: string; author_campus: string | null;
  mine: boolean; tags: Tag[]; pinned: boolean; locked: boolean; hidden: boolean; hidden_reason: string | null; upvotes: number; voted: boolean;
  accepted_reply_id: number | null; created_at: string; last_activity_at: string; following: boolean; can_moderate: boolean; can_accept: boolean;
  can_reply: boolean; can_vote: boolean; flags: { id: number; reply_id: number | null; reason: string; at: string }[]; replies: Reply[];
};
export type ListArgs = { category: number | null; tag: number | null; campus: number | null; sort: string; q: string; filter: string | null; offset: number };

export const talkHome = () => call<Home>("talk_home", {}, "Could not open TALK.");
export const listThreads = (a: ListArgs) =>
  call<ThreadRow[]>("talk_threads", { p_category: a.category, p_tag: a.tag, p_campus: a.campus, p_sort: a.sort, p_q: a.q || null, p_offset: a.offset, p_filter: a.filter }, "Could not load the threads.");
export const viewThread = (id: number) => call<ThreadView>("talk_thread_view", { p_thread: id }, "Could not open the thread.");
export const postThread = (a: { category: number; title: string; body: string; tags: string[]; campuses: number[] }) =>
  call<number>("talk_post_thread", { p_category: a.category, p_title: a.title, p_body: a.body, p_tags: a.tags, p_campuses: a.campuses }, "Could not post.");
export const postReply = (thread: number, body: string) => call<number>("talk_post_reply", { p_thread: thread, p_body: body }, "Could not reply.");
export const acceptReply = (reply: number) => call<boolean>("talk_accept", { p_reply: reply }, "Could not mark the answer.");
export const vote = (thread: number | null, reply: number | null) => call<boolean>("talk_vote", { p_thread: thread, p_reply: reply }, "Could not upvote.");
export const moderate = (thread: number | null, reply: number | null, action: string, extra: { reason?: string; category?: number; tags?: string[]; campuses?: number[] } = {}) =>
  call<null>("talk_moderate", { p_thread: thread, p_reply: reply, p_action: action, p_reason: extra.reason ?? null, p_category: extra.category ?? null,
    p_tags: extra.tags ?? null, p_campuses: extra.campuses ?? null }, "Could not change it.");
export const flag = (thread: number, reply: number | null, reason: string) => call<null>("talk_flag", { p_thread: thread, p_reply: reply, p_reason: reason }, "Could not report it.");
export const follow = (thread: number, on: boolean) => call<boolean>("talk_follow", { p_thread: thread, p_on: on }, "Could not change it.");

// settings (the institution's admins)
export type Settings = {
  space: { id: number; name: string; description: string; color: string | null; students_on: boolean; staff_on: boolean; university: boolean; default_name: string };
  categories: { id: number; name: string; sort: number; staff_only: boolean; answers: boolean; archived: boolean; threads: number }[];
  campuses: { id: number; name: string }[];
  moderators: { id: number; kind: "staff" | "student"; person_id: number; name: string; home: string | null; campus_id: number | null; scope: string }[];
};
export const talkSettings = () => call<Settings>("talk_settings", {}, "Could not load the TALK settings.");
export const saveSettings = (a: { name: string; description: string; color: string; students: boolean; staff: boolean }) =>
  call<null>("talk_settings_save", { p_name: a.name, p_description: a.description, p_color: a.color || null, p_students: a.students, p_staff: a.staff }, "Could not save.");
export const saveCategory = (a: { id: number | null; name: string; sort: number; staffOnly: boolean; answers: boolean; archived: boolean }) =>
  call<number>("talk_category_save", { p_id: a.id, p_name: a.name, p_sort: a.sort, p_staff_only: a.staffOnly, p_answers: a.answers, p_archived: a.archived }, "Could not save the category.");
export const findPeople = (q: string) => call<{ kind: "staff" | "student"; id: number; name: string; home: string; detail: string | null }[]>("talk_people", { p_q: q }, "Could not search.");
export const setModerator = (kind: "staff" | "student", person: number, campus: number | null, on: boolean) =>
  call<null>("talk_moderator_set", { p_kind: kind, p_person: person, p_campus: campus, p_on: on }, "Could not change the moderator.");
