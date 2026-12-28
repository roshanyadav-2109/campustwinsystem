"use server";
import { createClient } from "@/lib/supabase/server";
import type { NoticeChoices } from "@/lib/notice-types";

// Reactions, comments, polls and read receipts on a notice (migration 0994). Every call goes through a database function that checks who the person is.
type R<T = undefined> = ({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
const clean = (e: { message: string; code?: string }) => (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column|permission/i.test(e.message)) ? e.message : "That did not work. Try again; if it keeps failing, ask your office.");

// The extras picked while writing a notice, saved against the new notice. A plain notice with nothing picked saves nothing.
export async function saveNoticeChoices(id: number, c: NoticeChoices): Promise<R> {
  const lines = c.poll ? c.options.split("\n").map((x) => x.trim()).filter(Boolean) : [];
  if (c.poll && (lines.length < 2 || lines.length > 8)) return { ok: false, error: "A poll needs 2 to 8 choices." };
  const poll = c.poll ? { options: lines, multiple: c.multiple, results: c.results, closes_at: c.closesOn ? `${c.closesOn}T23:59:00+05:30` : null } : null;
  const supabase = await createClient();
  const { error } = await supabase.rpc("announcement_set_extras" as never, { p_id: id, p_label: c.label || null, p_reactions: c.reactions, p_comments: c.comments, p_poll: poll } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}

export async function reactToNotice(id: number, kind: "like" | "ack" | null): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("announcement_react" as never, { p_id: id, p_kind: kind } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}

export async function voteInNotice(id: number, options: number[]): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("announcement_vote" as never, { p_id: id, p_options: options } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}

export async function closeNoticePoll(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("announcement_poll_close" as never, { p_id: id } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}

export async function markNoticeRead(id: number): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("announcement_mark_read" as never, { p_id: id } as never);
}

export type NoticeComment = { id: number; name: string; staff_id?: number | null; student_id?: number | null; role: string; body: string; at: string; hidden: boolean; mine: boolean };
export async function getNoticeComments(id: number): Promise<R<NoticeComment[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("announcement_comments" as never, { p_id: id } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true, data: (data ?? []) as unknown as NoticeComment[] };
}

export async function addNoticeComment(id: number, body: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("announcement_comment_add" as never, { p_id: id, p_body: body } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}

export async function moderateNoticeComment(commentId: number, action: "hide" | "show" | "delete"): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("announcement_comment_mod" as never, { p_comment: commentId, p_action: action } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true };
}

export type NoticeReaders = { total: number; read: number; unread: { id: number; name: string; admission_no: string }[] };
export async function getNoticeReaders(id: number): Promise<R<NoticeReaders>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("announcement_readers" as never, { p_id: id } as never);
  return error ? { ok: false, error: clean(error) } : { ok: true, data: data as unknown as NoticeReaders };
}
