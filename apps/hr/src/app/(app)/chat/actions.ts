"use server";
import { revalidatePath } from "next/cache";
import { chatDb } from "@/lib/chat";
import { friendly } from "@/lib/format";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import { chatKey, chatKeyBelongs, headObject, presignGetNamed, presignPut, storageReady } from "@/lib/r2";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";

type R<T = object> = { error: string } | ({ error?: undefined } & T);
const fail = (m: string | undefined): { error: string } => ({ error: friendly(m) });
type Att = { key: string; name: string; type: string; size: number };

export async function sendMessage(conv: number, body: string, reply: number | null, mentions: string[], att: Att | null): Promise<R<{ id: number }>> {
  const { ldb, org } = await chatDb();
  if (att) {
    if (!chatKeyBelongs(att.key, org, conv)) return { error: "That file does not belong here. Attach it again." };
    const head = await headObject(att.key);
    if (!head || head.size <= 0 || head.size > DOC_MAX_BYTES) return { error: "The file did not arrive. Attach it again." };
    att = { ...att, size: head.size };
  }
  const { data, error } = await ldb.rpc("chat_send", { p_org: org, p_conv: conv, p_body: body, p_reply: reply, p_mentions: mentions.slice(0, 20), p_att: att });
  if (error) {
    if (att) await deleteOrQueue(ldb, org, att.key);
    return fail(error.message);
  }
  return { id: data as number };
}

export async function prepareChatFile(conv: number, contentType: string, size: number): Promise<R<{ url: string; key: string }>> {
  const { ldb, org } = await chatDb();
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!DOC_TYPES.includes(contentType)) return { error: "Send a PDF, Word file or image (JPEG, PNG, WebP)." };
  if (!Number.isFinite(size) || size <= 0 || size > DOC_MAX_BYTES) return { error: "A file can be up to 10 MB." };
  const ok = await ldb.rpc("chat_attach_ok", { p_org: org, p_conv: conv });
  if (ok.data !== true) return { error: "You cannot send files here." };
  const key = chatKey(org, conv, contentType);
  await noteUpload(ldb, org, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function chatFileLink(msg: number): Promise<R<{ url: string }>> {
  const { ldb } = await chatDb();
  const { data, error } = await ldb.rpc("chat_file", { p_msg: msg });
  if (error || !data) return fail(error?.message);
  return { url: await presignGetNamed(data.key, data.name) };
}

export async function editMessage(msg: number, body: string): Promise<R> {
  const { ldb } = await chatDb();
  const { error } = await ldb.rpc("chat_edit", { p_msg: msg, p_body: body });
  return error ? fail(error.message) : {};
}

export async function deleteMessage(msg: number): Promise<R> {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_delete", { p_msg: msg });
  if (error) return fail(error.message);
  if (typeof data === "string") await deleteOrQueue(ldb, org, data);
  return {};
}

// Decisions on a card use the very same database functions as the Approvals page; the database checks the person again.
export async function decideCard(kind: string, ref: number, approve: boolean, note: string): Promise<R> {
  const { ldb } = await chatDb();
  const fn = ({ leave: "decide_leave", fix: "decide_regularisation", comp_off: "decide_comp_off", claim: "decide_claim" } as Record<string, string>)[kind];
  if (!fn || !Number.isInteger(ref)) return { error: "Unknown request." };
  const n = note.trim().slice(0, 500);
  if (kind === "claim" && !approve && !n) return { error: "Say why the claim is declined." };
  const args = kind === "claim" ? { p_claim: ref, p_approve: approve, p_note: n || null } : { p_request: ref, p_approve: approve, p_note: n || null };
  const { error } = await ldb.rpc(fn, args);
  if (error) return fail(error.message);
  revalidatePath("/approvals");
  return {};
}

export async function startDirect(user: string): Promise<R<{ id: number }>> {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_start_direct", { p_org: org, p_other: user });
  return error ? fail(error.message) : { id: data as number };
}
export async function openDesk(): Promise<R<{ id: number }>> {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_desk_open", { p_org: org });
  return error ? fail(error.message) : { id: data as number };
}
export async function findPeople(q: string): Promise<{ user: string; name: string; code: string; department: string | null }[]> {
  const { ldb, org } = await chatDb();
  const { data } = await ldb.rpc("chat_people", { p_org: org, p_q: q.slice(0, 60) });
  return (data ?? []) as { user: string; name: string; code: string; department: string | null }[];
}
export async function conversationMembers(conv: number): Promise<{ user: string; name: string; role: string }[]> {
  const { ldb, org } = await chatDb();
  const { data } = await ldb.rpc("chat_members", { p_org: org, p_conv: conv });
  return (data ?? []) as { user: string; name: string; role: string }[];
}
export async function openConversation(conv: number, before: number | null) {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_open", { p_org: org, p_conv: conv, p_before: before });
  return error ? { error: friendly(error.message) } : { data };
}
export async function blockUser(user: string, on: boolean): Promise<R> {
  const { ldb, org } = await chatDb();
  const { error } = await ldb.rpc("chat_block", { p_org: org, p_user: user, p_on: on });
  return error ? fail(error.message) : {};
}
export async function reportMessage(msg: number, reason: string): Promise<R> {
  const { ldb, org } = await chatDb();
  const { error } = await ldb.rpc("chat_report", { p_org: org, p_msg: msg, p_reason: reason });
  return error ? fail(error.message) : {};
}
export async function deskSet(conv: number, action: string, user: string | null): Promise<R> {
  const { ldb, org } = await chatDb();
  const { error } = await ldb.rpc("chat_desk_set", { p_org: org, p_conv: conv, p_action: action, p_user: user });
  return error ? fail(error.message) : {};
}
export type DeskRow = { id: number; name: string; status: string; assigned_name: string | null; at: string | null; waiting: boolean; mine: boolean; preview: string | null };
export async function deskInbox(status: string): Promise<DeskRow[]> {
  const { ldb, org } = await chatDb();
  const { data } = await ldb.rpc("chat_desk_inbox", { p_org: org, p_status: status === "closed" ? "closed" : status === "all" ? "all" : "open" });
  return (data ?? []) as DeskRow[];
}
export async function hrTeam() {
  const { ldb, org } = await chatDb();
  const { data } = await ldb.rpc("chat_hr_team", { p_org: org });
  return (data ?? []) as { user: string; name: string }[];
}
export async function createGroup(title: string, members: string[]): Promise<R<{ id: number }>> {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_group_create", { p_org: org, p_title: title, p_members: members });
  return error ? fail(error.message) : { id: data as number };
}
export async function updateGroup(conv: number, add: string[], remove: string[]): Promise<R> {
  const { ldb, org } = await chatDb();
  const { error } = await ldb.rpc("chat_group_update", { p_org: org, p_conv: conv, p_title: null, p_add: add, p_remove: remove });
  return error ? fail(error.message) : {};
}
export async function saveChatSettings(scope: string, team: boolean, files: boolean, months: number | null): Promise<R> {
  const { ldb, org } = await chatDb();
  const { error } = await ldb.rpc("chat_setting_save", { p_org: org, p_scope: scope, p_team: team, p_files: files, p_months: months });
  if (error) return fail(error.message);
  revalidatePath("/chat/settings");
  return {};
}
export async function syncTeams(): Promise<R<{ n: number }>> {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_sync_teams", { p_org: org });
  return error ? fail(error.message) : { n: data as number };
}
export async function purgeOld(): Promise<R<{ n: number }>> {
  const { ldb, org } = await chatDb();
  const { data, error } = await ldb.rpc("chat_purge_now", { p_org: org });
  return error ? fail(error.message) : { n: data as number };
}
export async function reportSeen(id: number): Promise<R> {
  const { ldb, org } = await chatDb();
  const { error } = await ldb.rpc("chat_report_seen", { p_org: org, p_id: id });
  if (!error) revalidatePath("/chat/settings");
  return error ? fail(error.message) : {};
}
