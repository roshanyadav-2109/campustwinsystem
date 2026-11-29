"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type R<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/forms";

export type FKind = "single" | "multi" | "dropdown" | "text" | "paragraph" | "number" | "date" | "scale" | "grid";
export type FQuestion = { id?: number; kind: FKind; prompt: string; hint?: string | null; options: string[]; config: { min?: number; max?: number; low?: string; high?: string; rows?: string[] };
  required: boolean; section_title?: string | null; section_note?: string | null; image_url?: string | null };
export type FormIn = { title: string; description: string; to_students: boolean; to_guardians: boolean; to_staff: boolean; section_ids: number[]; staff_roles: string[]; staff_titles: number[]; academic_year_id: number | null;
  anonymous: boolean; editable: boolean; opens_at: string | null; closes_at: string | null; done_message: string; questions: FQuestion[] };

export async function saveForm(id: number | null, f: FormIn): Promise<R<number>> {
  if (!f.title.trim()) return { ok: false, error: "Give the form a title." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_form" as never, { p_id: id, p: f } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the form.") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved.", data: Number(data) };
}
export async function publishForm(id: number, publish: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("publish_form" as never, { p_id: id, p_publish: publish } as never);
  if (error) return { ok: false, error: clean(error, "Could not change it.") };
  revalidatePath(PATH);
  return { ok: true, message: publish ? "Published: the group can open it now." : "Hidden." };
}
export async function deleteForm(id: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_form" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not delete it.") };
  revalidatePath(PATH);
  return { ok: true, message: "Deleted." };
}
export async function submitForm(id: number, answers: Record<string, unknown>, studentId?: number | null): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_form" as never, { p_id: id, p_answers: answers, p_student: studentId ?? null } as never);
  if (error) return { ok: false, error: clean(error, "Could not send your answers.") };
  revalidatePath(PATH);
  return { ok: true, message: "Thank you: your answers are in." };
}
