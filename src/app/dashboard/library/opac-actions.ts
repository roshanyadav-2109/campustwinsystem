"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// Library OPAC and e-library writes (0847). Each goes through a database function that checks who may do it;
// these only check the shape of what was typed.
type R = { ok: true; message?: string; id?: number } | { ok: false; error: string };
const PATH = "/dashboard/library";
const clean = (e: { message: string }, f: string) => (e.message.length < 200 && !/violates|function|relation|column|schema/.test(e.message) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const isId = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

async function library() {
  const s = await getSession();
  return s?.staffId && (s.staffRole === "office" || s.accessTypes.includes("librarian")) ? s : null;
}
async function call(fn: string, args: Record<string, unknown>, fail: string): Promise<{ data: unknown } | { error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { error: clean(error, fail) };
  revalidatePath(PATH, "layout");
  return { data };
}

/** A student reserves a book that is out; a parent reserves for the chosen child. */
export async function reserveBook(bookId: number, studentId: number | null): Promise<R> {
  if (!isId(bookId) || (studentId !== null && !isId(studentId))) return { ok: false, error: "That book could not be found." };
  const res = await call("opac_hold", { p_book: bookId, p_student: studentId }, "Could not reserve.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, id: Number(res.data), message: "Reserved. You will be told when a copy is back." };
}

export type ResourceInput = {
  id?: number | null; kind: string; title: string; url: string; fileUrl: string; provider: string; subject: string; access: string;
  audience: string; programmeId: string; note: string; description: string; active: boolean;
};
export async function saveResource(input: ResourceInput): Promise<R> {
  if (!(await library())) return { ok: false, error: "Only the library can change e-resources." };
  if (!/^https:\/\/\S+$/.test(input.url.trim())) return { ok: false, error: "The link must start with https://" };
  if (input.fileUrl.trim() && !/^https:\/\/\S+$/.test(input.fileUrl.trim())) return { ok: false, error: "The file link must start with https://" };
  const res = await call("library_resource_save", { p: {
    id: input.id ?? null, kind: input.kind, title: input.title, url: input.url.trim(), file_url: input.fileUrl.trim(), provider: input.provider, subject: input.subject,
    access: input.access, audience: input.audience, programme_id: input.programmeId || null, note: input.note, description: input.description, active: input.active,
  } }, "Could not save the resource.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, id: Number(res.data), message: "Saved." };
}

export async function removeResource(id: number): Promise<R> {
  if (!(await library())) return { ok: false, error: "Only the library can change e-resources." };
  if (!isId(id)) return { ok: false, error: "That resource could not be found." };
  const res = await call("remove_library_link", { p_id: id }, "Could not remove it.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: "Removed." };
}

export async function savePublicCatalogue(enabled: boolean, intro: string): Promise<R> {
  if (!(await library())) return { ok: false, error: "Only the library can change this." };
  const res = await call("library_opac_settings_save", { p_enabled: enabled === true, p_intro: intro.slice(0, 400) }, "Could not save.");
  return "error" in res ? { ok: false, error: res.error } : { ok: true, message: enabled ? "The public catalogue is on." : "The public catalogue is off." };
}
