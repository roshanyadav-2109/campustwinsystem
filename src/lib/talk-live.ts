"use client";
// TALK (the college or university community forum): every call goes from the browser straight to the database with the
// user's own sign-in; the database functions (0243) resolve the caller's TALK from their institution and check everything,
// so a busy forum does not spend the website's request allowance.
import { createClient } from "@/lib/supabase/client";
import { INSTITUTION_HEADER } from "@/lib/host-slug";

let client: ReturnType<typeof createClient> | null = null;
// On TALK's own site (talk<short>.campustwin.org) calls name the institution the person takes part from (0244
// talk_host_entry); inside the ERP they follow the site's own institution as everywhere else.
let school: string | null = null;
let onHost = false;
export function setTalkSite(slug: string) {
  if (school !== slug) { school = slug; client = null; }
  onHost = true;
}
const db = () => (client ??= school ? createClient({ [INSTITUTION_HEADER]: school }) : createClient());
/** Where TALK's pages are: clean paths on its own site, under /dashboard/talk inside the ERP. */
export const talkPath = {
  home: () => (onHost ? "/" : "/dashboard/talk"),
  thread: (id: number) => (onHost ? `/t/${id}` : `/dashboard/talk/${id}`),
  settings: () => (onHost ? "/settings" : "/dashboard/settings/talk"),
};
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
  space: { id: number; name: string; description: string; color: string | null; university: boolean; host: string | null; edit_hours: number };
  me: { allowed: boolean; reason: string; kind: "staff" | "student" | null; can_post: boolean; moderator: boolean; admin: boolean; campus_id: number | null };
  categories: Category[];
  campuses: Campus[];
  tags: { id: number; name: string; n: number }[];
};
export type ThreadRow = {
  id: number; title: string; snippet: string; category_id: number; category: string; author: string; author_role: string; author_campus: string | null;
  tags: Tag[]; pinned: boolean; locked: boolean; hidden: boolean; reply_count: number; upvotes: number; accepted: boolean; mine: boolean; voted: boolean;
  flags: number; last_activity_at: string; created_at: string; unread: boolean; edited: boolean; deleted: boolean;
};
export type Reply = {
  id: number; body: string; author: string; author_role: string; author_campus: string | null; mine: boolean; hidden: boolean; hidden_reason: string | null;
  upvotes: number; voted: boolean; accepted: boolean; created_at: string; edited_at: string | null; deleted: boolean;
  can_edit: boolean; can_delete: boolean; has_history: boolean;
};
export type ThreadView = {
  id: number; title: string; body: string; category_id: number; category: string; answers: boolean; author: string; author_role: string; author_campus: string | null;
  mine: boolean; tags: Tag[]; pinned: boolean; locked: boolean; hidden: boolean; hidden_reason: string | null; upvotes: number; voted: boolean;
  accepted_reply_id: number | null; created_at: string; last_activity_at: string; following: boolean; can_moderate: boolean; can_accept: boolean;
  can_reply: boolean; can_vote: boolean; edited_at: string | null; deleted: boolean; can_edit: boolean; can_delete: boolean; has_history: boolean;
  edit_hours: number; people: Record<string, string>; flags: { id: number; reply_id: number | null; reason: string; at: string }[]; replies: Reply[];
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
export type Person = { key: string; name: string; role: string; campus: string | null };
export const findMentions = (q: string) => call<Person[]>("talk_mention_search", { p_q: q }, "Could not search.");
export const editPost = (thread: number | null, reply: number | null, title: string | null, body: string) =>
  call<null>("talk_edit", { p_thread: thread, p_reply: reply, p_title: title, p_body: body }, "Could not save the change.");
export const deletePost = (thread: number | null, reply: number | null) => call<null>("talk_delete", { p_thread: thread, p_reply: reply }, "Could not delete it.");
export type Version = { kind: "edit" | "delete"; title: string | null; body: string; by_name: string; at: string };
export const postHistory = (thread: number, reply: number | null) => call<Version[]>("talk_post_history", { p_thread: thread, p_reply: reply }, "Could not load earlier versions.");
export const markRead = (thread: number) => call<null>("talk_mark_read", { p_thread: thread }, "");
export const markAllRead = () => call<null>("talk_mark_all_read", {}, "Could not mark them read.");
export const unreadCount = () => call<number>("talk_unread_count", {}, "");

// settings (the institution's admins)
export type Settings = {
  space: { id: number; name: string; description: string; color: string | null; students_on: boolean; staff_on: boolean; university: boolean; default_name: string;
    host: string | null; edit_hours: number };
  categories: { id: number; name: string; sort: number; staff_only: boolean; answers: boolean; archived: boolean; threads: number }[];
  campuses: { id: number; name: string }[];
  moderators: { id: number; kind: "staff" | "student"; person_id: number; name: string; home: string | null; campus_id: number | null; scope: string }[];
};
export const talkSettings = () => call<Settings>("talk_settings", {}, "Could not load the TALK settings.");
export const saveSettings = (a: { name: string; description: string; color: string; students: boolean; staff: boolean; host: string; editHours: number }) =>
  call<null>("talk_settings_save", { p_name: a.name, p_description: a.description, p_color: a.color || null, p_students: a.students, p_staff: a.staff,
    p_host: a.host || null, p_edit_hours: a.editHours }, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).");
export const checkHost = (label: string) => call<string | null>("talk_host_check", { p_label: label }, "Could not check the address.");
export const saveCategory = (a: { id: number | null; name: string; sort: number; staffOnly: boolean; answers: boolean; archived: boolean }) =>
  call<number>("talk_category_save", { p_id: a.id, p_name: a.name, p_sort: a.sort, p_staff_only: a.staffOnly, p_answers: a.answers, p_archived: a.archived }, "Could not save the category.");
export const findPeople = (q: string) => call<{ kind: "staff" | "student"; id: number; name: string; home: string; detail: string | null }[]>("talk_people", { p_q: q }, "Could not search.");
export const setModerator = (kind: "staff" | "student", person: number, campus: number | null, on: boolean) =>
  call<null>("talk_moderator_set", { p_kind: kind, p_person: person, p_campus: campus, p_on: on }, "Could not change the moderator.");

// ---------- TALK spaces, settings, rankings, insights, previews and attachments (0810–0817) ----------
export type TopicRow = ThreadRow & { posters: string[] | null; views: number; bookmarked: boolean };
export const listTopics = (a: ListArgs) =>
  call<TopicRow[]>("talk_topics", { p_category: a.category, p_tag: a.tag, p_campus: a.campus, p_sort: a.sort, p_q: a.q || null, p_offset: a.offset, p_filter: a.filter }, "Could not load the topics.");
export const bookmark = (thread: number, on: boolean) => call<boolean>("talk_bookmark", { p_thread: thread, p_on: on }, "Could not change the bookmark.");
export type DirRow = { name: string; role: string; campus: string | null; topics: number; replies: number; solutions: number };
export const directory = () => call<DirRow[]>("talk_directory", {}, "Could not load people.");

export type SpaceState = "current" | "past" | "earlier" | "mod" | "open";
export type MySpace = { id: number; kind: "campus" | "class" | "course"; name: string; state: SpaceState; until: string | null; can_ask: boolean; year: string | null; term: string | null; unread: boolean };
const short = <T extends { name: string; kind: string }>(x: T): T => (x.kind === "campus" ? { ...x, name: x.name.replace(/ Campus$/, "") } : x);
export const mySpaces = () => call<MySpace[]>("talk_my_spaces", {}, "Could not load your spaces.").then((r) => (r.ok ? { ok: true as const, data: r.data.map(short) } : r));
export type SpaceView = {
  id: number; kind: "campus" | "class" | "course"; name: string; code: string | null; term: string | null; style: "forum" | "notices"; members: number; staff: number; students: number;
  people: string[]; state: SpaceState; until: string | null; can_ask: boolean; can_post: boolean; following: boolean; notify: "default" | "all" | "off"; school_id: number; closed: boolean;
  /** a course space: its semester and course, and the person's part in its doubts (null: none) */
  semester_id: number | null; course_id: number | null; doubts: { role: string; open: boolean; waiting: number } | null;
};
export const spaceView = (room: number) => call<SpaceView>("talk_space_view", { p_room: room }, "Could not open the space.").then((r) => (r.ok ? { ok: true as const, data: short(r.data) } : r));
export type Conv = { id: number; title: string; author: string; at: string; body: string; solved: boolean; pinned: boolean; locked: boolean; new: boolean; replies: number;
  last: { id: number; author: string; body: string; accepted: boolean }[] };
export const spaceTopics = (room: number) => call<Conv[]>("talk_space_topics", { p_room: room, p_before: null }, "Could not load the conversations.");
export const spaceMembers = (room: number) =>
  call<{ staff: { name: string; detail: string }[]; students: { name: string; detail: string }[]; student_count: number }>("talk_space_members", { p_room: room }, "Could not load the members.");
export const spacePinned = (room: number) => call<{ id: number; title: string; author: string; at: string }[]>("talk_space_pinned", { p_room: room }, "Could not load pinned topics.");
export type SpaceFile = { thread: number; kind: string; name: string; url: string | null; mime?: string | null; bytes?: number | null; site?: string | null; by: string; at: string };
export const spaceFiles = (room: number) => call<SpaceFile[]>("talk_space_files", { p_room: room }, "Could not load the files.");
export const spaceFollow = (room: number, follow: boolean, notify: string | null = null) =>
  call<{ following: boolean; notify: string }>("talk_space_follow", { p_room: room, p_follow: follow, p_notify: notify }, "Could not change it.");

export type Prefs = { replies: boolean; mentions: boolean; new_in_spaces: boolean; solutions: boolean; quiet_on: boolean; quiet_from: string; quiet_to: string; quiet_days: number[];
  paused_until: string | null; show_in_rankings: boolean; spaces: string[] };
export const prefGet = () => call<Prefs>("talk_pref_get", {}, "Could not load your settings.");
export const prefSave = (p: Partial<Omit<Prefs, "spaces">>) => call<Prefs>("talk_pref_save", { p }, "Could not save your settings.");

export type RankRow = { rank: number; name: string; hidden: boolean; detail: string | null; points: number; move: number | null; me: boolean };
export type Rankings = { rows: RankRow[]; me: { rank: number; name: string; detail: string | null; points: number; move: number | null; to_next: number | null; next_rank: number } | null; total: number };
export const rankings = (room: number | null, who: "students" | "staff", range: "week" | "month" | "semester") =>
  call<Rankings>("talk_rankings", { p_room: room, p_who: who, p_range: range }, "Could not load the rankings.");

export type Range = "week" | "month" | "semester";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;
export const insights = (room: number | null, range: Range) => call<Json>("talk_insights", { p_room: room, p_range: range }, "Could not load insights.");
export const myInsights = (range: Range) => call<Json>("talk_my_insights", { p_range: range }, "Could not load your insights.");
export const nudge = (thread: number) => call<boolean>("talk_nudge", { p_thread: thread }, "Could not nudge it.");

export type Embed = { url: string; kind: "video" | "doc" | "sheet" | "slides" | "office" | "pdf" | "image" | "code" | "topic" | "site"; title?: string; sub?: string; site?: string; dur?: string; pages?: number };
export type Att = { id?: number; reply?: number | null; kind: "drive" | "onedrive" | "photo" | "file" | "voice"; name: string; url?: string | null; object_key?: string; mime?: string | null;
  bytes?: number | null; orig_bytes?: number | null; duration?: number | null; waveform?: number[] | null; removed?: boolean; can_remove?: boolean };
export const ask = (a: { room: number | null; category: number | null; title: string; body: string; tags: string[]; campuses: number[]; embeds: Embed[]; atts: Att[] }) =>
  call<number>("talk_ask", { p_room: a.room, p_category: a.category, p_title: a.title, p_body: a.body, p_tags: a.tags, p_campuses: a.campuses, p_embeds: a.embeds, p_atts: a.atts }, "Could not post.");
export const replyX = (thread: number, body: string, embeds: Embed[], atts: Att[]) =>
  call<number>("talk_reply_x", { p_thread: thread, p_body: body, p_embeds: embeds, p_atts: atts }, "Could not reply.");
export type Extras = { embeds: Embed[]; replies: Record<string, Embed[]>; atts: Att[]; groups: Record<string, string> };
export const threadExtras = (thread: number) => call<Extras>("talk_thread_extras", { p_thread: thread }, "");
export const removeAttachment = (id: number, reason: string | null) => call<boolean>("talk_attachment_remove", { p_id: id, p_reason: reason }, "Could not remove it.");
export const mediaStatus = () => call<{ storage: string | null; links: boolean }>("talk_media_status", {}, "");
export const embedGet = (urls: string[]) => call<Record<string, Embed & { ok: boolean }>>("talk_embed_get", { p_urls: urls }, "");
export type Group = { token: string; label: string; detail: string };
export const mentionFind = (q: string, room: number | null) => call<{ people: Person[]; groups: Group[] }>("talk_mention_find", { p_q: q, p_room: room }, "Could not search.");

export type Waiting = {
  student_leave: { id: number; student: string; section: string; from: string; to: string; reason: string | null; kind: string | null; proof: boolean; at: string }[];
  staff_step: { id: number; staff: string; type: string | null; from: string; to: string; days: number; reason: string | null; step: string; at: string }[];
  staff_final: { id: number; staff: string; type: string | null; from: string; to: string; days: number; reason: string | null; at: string }[];
  desk: Json[];
  doubts: { id: number; course: string; title: string; why: string; at: string }[];
};
export const waiting = () => call<Waiting>("talk_waiting", {}, "Could not load what is waiting on you.");
export type Note = { id: number; title: string; body: string; link: string | null; event_key: string | null; read_at: string | null; created_at: string };
export const myNotes = () => call<Note[]>("my_notifications", { p_limit: 30 }, "");
/** any database function by name (the inbox's existing decide functions) */
export const rpc = <T,>(name: string, args: Record<string, unknown>, fail: string) => call<T>(name, args, fail);
export const myData = () => call<Json>("talk_my_data", {}, "Could not make the file.");
export const deleteMine = () => call<{ topics: number; replies: number }>("talk_delete_mine", {}, "Could not delete your posts.");
