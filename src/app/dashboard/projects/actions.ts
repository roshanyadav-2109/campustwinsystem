"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Final-year / semester projects (0980): groups, topics, guides, reviews, marks, weekly log, files.
// The database takes the person from the session and decides every permission; these only pass values on.
export type Done = { ok: true; message?: string; id?: number } | { ok: false; error: string };

const clean = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message : `${fallback} Try again; if it keeps failing, ask your coordinator.`;

async function call(fn: string, args: Record<string, unknown>, fallback: string, message?: string): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: clean(error, fallback) };
  revalidatePath("/dashboard/projects", "layout");
  return { ok: true, message, id: typeof data === "number" ? data : undefined };
}

// ---- the project (offering), guides, topics
export type OfferingInput = {
  course_id: number; semester_id: number; department_id: number | null; title: string; coordinator_id: number | null; section_ids: number[];
  min_size: number; max_size: number; formation: string; topics: string; pref_count: number; guide_capacity: number;
  groups_by: string; topics_by: string; prefs_by: string; similarity_limit: number; log_on: boolean; status?: string;
};
export async function saveOffering(id: number | null, p: OfferingInput) { return call("project_save_offering", { p_id: id, p }, "Could not save the project.", "Saved."); }
export async function setGuides(offering: number, rows: { staff_id: number; capacity: number | null }[]) {
  return call("project_set_guides", { p_offering: offering, p_rows: rows }, "Could not save the guides.", "Guides saved.");
}
export async function saveTopic(id: number | null, offering: number, title: string, abstract: string, domain: string) {
  return call("project_save_topic", { p_id: id, p_offering: offering, p_title: title, p_abstract: abstract, p_domain: domain }, "Could not save the topic.", "Topic saved.");
}
export async function deleteTopic(id: number) { return call("project_delete_topic", { p_id: id }, "Could not remove the topic.", "Removed."); }

// ---- groups
export async function createGroup(offering: number, name: string, students: number[] | null) {
  return call("project_create_group", { p_offering: offering, p_name: name || null, p_students: students && students.length ? students : null }, "Could not make the group.", "Group made.");
}
export async function setMembers(group: number, students: number[], leader: number | null) {
  return call("project_set_members", { p_group: group, p_students: students, p_leader: leader }, "Could not save the members.", "Members saved.");
}
export async function joinGroup(group: number) { return call("project_join", { p_group: group }, "Could not send the request.", "Request sent to the group leader."); }
export async function decideJoin(group: number, student: number, accept: boolean) {
  return call("project_join_decide", { p_group: group, p_student: student, p_accept: accept }, "Could not answer the request.", accept ? "Added to the group." : "Request declined.");
}
export async function leaveGroup(group: number) { return call("project_leave", { p_group: group }, "Could not leave the group.", "Done."); }
export async function deleteGroup(group: number) { return call("project_delete_group", { p_group: group }, "Could not remove the group.", "Group removed."); }

// ---- topic, guide choices, allotment
export async function sendTopic(group: number, topic: number | null, title: string, abstract: string, domain: string, industry: boolean, company: string) {
  return call("project_send_topic", { p_group: group, p_topic: topic, p_title: title, p_abstract: abstract, p_domain: domain, p_industry: industry, p_company: company || null },
    "Could not send the topic.", "Topic saved.");
}
export async function decideTopic(group: number, approve: boolean, note: string) {
  return call("project_decide_topic", { p_group: group, p_approve: approve, p_note: note || null }, "Could not record the decision.", approve ? "Topic approved." : "Sent back to the group.");
}
export async function setPrefs(group: number, staff: number[]) { return call("project_set_prefs", { p_group: group, p_staff: staff }, "Could not save your guide choices.", "Guide choices saved."); }
export async function autoAllot(offering: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_auto_allot" as never, { p_offering: offering } as never);
  if (error) return { ok: false, error: clean(error, "Could not allot guides.") };
  revalidatePath("/dashboard/projects", "layout");
  const r = data as unknown as { allotted: number; left: number };
  return { ok: true, message: `${r.allotted} allotted${r.left ? `, ${r.left} left (no free guide among their choices)` : ""}. The HoD confirms them.` };
}
export async function setGuide(group: number, guide: number | null, coGuide: number | null, external: string, externalOrg: string) {
  return call("project_set_guide", { p_group: group, p_guide: guide, p_co_guide: coGuide, p_external: external || null, p_external_org: externalOrg || null },
    "Could not save the guide.", "Guide saved.");
}
export async function confirmGuides(offering: number, groups: number[] | null) {
  return call("project_confirm_guides", { p_offering: offering, p_groups: groups }, "Could not confirm the guides.", "Guides confirmed.");
}

// ---- reviews, schedule, marks
export type ReviewInput = { name: string; kind: string; held_on: string; submit_kind: string; submit_by: string; criteria: { label: string; max: number }[]; assessment_type_id: number | null };
export async function saveReview(id: number | null, offering: number, p: ReviewInput) {
  return call("project_save_review", { p_id: id, p_offering: offering, p }, "Could not save the review.", "Review saved.");
}
export async function deleteReview(id: number) { return call("project_delete_review", { p_id: id }, "Could not remove the review.", "Removed."); }
export type SlotInput = { group_id: number; at: string | null; venue: string; panel: number[]; examiner: string; examiner_org: string; remove?: boolean };
export async function saveSchedule(review: number, rows: SlotInput[]) {
  return call("project_schedule", { p_review: review, p_rows: rows }, "Could not save the schedule.", "Schedule saved.");
}
export type MarkInput = { student_id: number; scores: (number | null)[] | null; absent: boolean; remark: string };
export async function saveMarks(review: number, group: number, rows: MarkInput[]) {
  return call("project_save_marks", { p_review: review, p_group: group, p_rows: rows }, "Could not save the marks.", "Marks saved.");
}
export async function sendMarks(review: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_send_marks" as never, { p_review: review } as never);
  if (error) return { ok: false, error: clean(error, "Could not send the marks.") };
  revalidatePath("/dashboard/projects", "layout");
  const r = data as unknown as { changed: number; new_tests: number; no_section: number };
  return { ok: true, message: `Sent: ${r.changed} mark${r.changed === 1 ? "" : "s"} changed${r.no_section ? `, ${r.no_section} student${r.no_section === 1 ? "" : "s"} with no class this year left out` : ""}.` };
}
export async function releaseMarks(review: number, on: boolean) {
  return call("project_release", { p_review: review, p_on: on }, "Could not change who sees the marks.", on ? "Students can see these marks now." : "Marks hidden from students.");
}

// ---- weekly log, similarity, completion
export async function saveLog(group: number, week: string, done: string, next: string) {
  return call("project_save_log", { p_group: group, p_week: week || null, p_done: done, p_next: next }, "Could not save the log.", "Log saved.");
}
export async function commentLog(log: number, comment: string) { return call("project_comment_log", { p_log: log, p_comment: comment }, "Could not save the comment.", "Comment saved."); }
export async function setSimilarity(group: number, percent: number | null, file: number | null) {
  return call("project_set_similarity", { p_group: group, p_percent: percent, p_file: file }, "Could not save the similarity check.", "Similarity saved.");
}
export async function closeGroup(group: number, done: boolean) { return call("project_close_group", { p_group: group, p_done: done }, "Could not change the group.", done ? "Marked completed." : "Opened again."); }

// ---- files (CampusTwin's private store; the database says who may add and open them)
const FILE_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
};
export async function signProjectFile(group: number, kind: string, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const ext = FILE_TYPES[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, PowerPoint, Word or ZIP file." };
  if (size > 25 * 1024 * 1024) return { ok: false, error: "The file is over 25 MB." };
  const supabase = await createClient();
  const { data: prefix } = await supabase.rpc("project_upload_ok" as never, { p_group: group, p_kind: kind } as never);
  if (!prefix) return { ok: false, error: "You can't add this file here." };
  const { presignPrivatePut } = await import("@/lib/r2");
  const key = `${String(prefix)}${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}
export async function addProjectFile(group: number, kind: string, review: number | null, key: string, name: string, size: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_add_file" as never, { p_group: group, p_kind: kind, p_review: review, p_key: key, p_name: name.slice(0, 200), p_size: size } as never);
  if (error) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(key); return { ok: false, error: clean(error, "Could not add the file.") }; }
  revalidatePath("/dashboard/projects", "layout");
  return { ok: true, id: Number(data), message: "File added." };
}
export async function deleteProjectFile(file: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_delete_file" as never, { p_file: file } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove the file.") };
  if (data) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(String(data)); }
  revalidatePath("/dashboard/projects", "layout");
  return { ok: true, message: "Removed." };
}
export async function projectFileLink(file: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("project_file_key" as never, { p_file: file } as never);
  const f = data as unknown as { key: string; name: string } | null;
  if (!f?.key) return { ok: false, error: "This file can't be opened." };
  const { presignGetNamed } = await import("@/lib/r2");
  return { ok: true, url: await presignGetNamed(f.key, f.name) };
}

// ---- NAAC / NBA project list
export type ExportRow = {
  year: string; semester: string; course_code: string; course: string; department: string | null; project: string; group: string; title: string | null;
  domain: string | null; industry: boolean; company: string | null; guide: string | null; co_guide: string | null; external_guide: string; students: string | null;
  student_count: number; similarity: number | null; status: string; examiner: string | null;
};
export async function projectExport(year: number | null): Promise<{ ok: true; rows: ExportRow[] } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_export" as never, { p_year: year } as never);
  if (error) return { ok: false, error: clean(error, "Could not make the list.") };
  return { ok: true, rows: (data ?? []) as unknown as ExportRow[] };
}
