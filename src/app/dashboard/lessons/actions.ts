"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type R = { ok: true; message: string; id?: number } | { ok: false; error: string };
const PATH = "/dashboard/lessons";
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export async function saveSyllabus(subjectId: number, classId: number | null, units: { title: string; topics: string[] }[]): Promise<R> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_syllabus" as never, { p_subject: subjectId, p_class: classId, p_units: units } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the syllabus.") };
  revalidatePath(PATH);
  return { ok: true, message: `Syllabus saved (${Number(data ?? 0)} topics).` };
}

export async function logLesson(input: { sectionId: number | null; subjectId: number; date: string; period: number | null; topics: number[]; summary: string; links: { title: string; url: string }[] }): Promise<R> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "Choose the date of the lesson." };
  const links = input.links.filter((l) => l.url.trim());
  if (links.some((l) => !/^https:\/\/\S+$/.test(l.url.trim()))) return { ok: false, error: "Links start with https://" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("log_lesson" as never, { p_section: input.sectionId, p_subject: input.subjectId, p_date: input.date, p_period: input.period,
    p_topics: input.topics, p_summary: input.summary, p_links: links.map((l) => ({ title: l.title.trim(), url: l.url.trim() })) } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the lesson.") };
  revalidatePath(PATH);
  return { ok: true, message: "Lesson saved; students can see it.", id: Number(data) };
}

const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx" };
export async function signLessonUpload(lessonId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const ext = TYPES[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, Word, PowerPoint, Excel, JPG or PNG file." };
  if (size > 25 * 1024 * 1024) return { ok: false, error: "The file is over 25 MB." };
  const supabase = await createClient();
  const { data: school } = await supabase.rpc("lesson_upload_ok" as never, { p_lesson: lessonId } as never);
  if (!school) return { ok: false, error: "You don't have permission for this. Open Who to contact to see who handles it." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(Number(school))}/lessons/${lessonId}/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}
export async function addLessonFile(lessonId: number, title: string, key: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_lesson_file" as never, { p_lesson: lessonId, p_title: title, p_key: key } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the file.") };
  revalidatePath(PATH);
  return { ok: true, message: "File added." };
}
// ------------------------------------------------------------ lessons planned ahead (1106) and topic outcomes (1105)
export async function savePlan(p: { id: number | null; sectionId: number; subjectId: number; date: string; period: number | null; topics: number[]; read: string; note: string; links: { title: string; url: string }[] }): Promise<R> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return { ok: false, error: "Choose the date of the lesson." };
  if (p.period != null && !Number.isInteger(p.period)) return { ok: false, error: "The period is a number." };
  const links = p.links.filter((l) => l.url.trim()).map((l) => ({ title: l.title.trim(), url: l.url.trim() }));
  if (links.some((l) => !/^https:\/\/\S+$/.test(l.url))) return { ok: false, error: "Links start with https://" };
  const { data, error } = await (await createClient()).rpc("save_lesson_plan" as never, { p_id: p.id, p_section: p.sectionId, p_subject: p.subjectId, p_date: p.date, p_period: p.period, p_topics: p.topics, p_read: p.read, p_note: p.note, p_links: links } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the plan.") };
  revalidatePath(PATH);
  return { ok: true, message: "Plan saved.", id: Number(data) };
}
export async function removePlan(id: number): Promise<R> {
  const { error } = await (await createClient()).rpc("remove_lesson_plan" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove the plan.") };
  revalidatePath(PATH);
  return { ok: true, message: "Plan removed." };
}
export async function signPlanUpload(planId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const ext = TYPES[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, Word, PowerPoint, Excel, JPG or PNG file." };
  if (size > 25 * 1024 * 1024) return { ok: false, error: "The file is over 25 MB." };
  const { data: school } = await (await createClient()).rpc("plan_upload_ok" as never, { p_plan: planId } as never);
  if (!school) return { ok: false, error: "Only the teacher of this subject can add files." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(Number(school))}/lessons/plan-${planId}/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}
export async function addPlanFile(planId: number, title: string, key: string): Promise<R> {
  const { error } = await (await createClient()).rpc("add_plan_file" as never, { p_plan: planId, p_title: title, p_key: key } as never);
  if (error) return { ok: false, error: clean(error, "Could not add the file.") };
  revalidatePath(PATH);
  return { ok: true, message: "File added." };
}
export async function removePlanFile(id: number): Promise<R> {
  const { error } = await (await createClient()).rpc("remove_plan_file" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove the file.") };
  revalidatePath(PATH);
  return { ok: true, message: "File removed." };
}
export async function planFileLink(id: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("plan_file_key" as never, { p_id: id } as never);
  if (error || !data) return { ok: false, error: "Not available." };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data)) };
}
export async function saveTopicOutcome(topicId: number, outcome: string, coId: number | null): Promise<R> {
  const { error } = await (await createClient()).rpc("save_topic_outcome" as never, { p_topic: topicId, p_outcome: outcome, p_co: coId } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the outcome.") };
  revalidatePath(PATH);
  return { ok: true, message: "Outcome saved." };
}
export async function removeMaterial(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_lesson_material" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  revalidatePath(PATH);
  return { ok: true, message: "Removed." };
}
export async function pinMaterial(id: number, on: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("pin_lesson_material" as never, { p_id: id, p_on: on } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true, message: on ? "Pinned to the course's resources." : "Unpinned." };
}
export async function materialLink(id: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lesson_material_key" as never, { p_id: id } as never);
  if (error || !data) return { ok: false, error: "Not available." };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data)) };
}
