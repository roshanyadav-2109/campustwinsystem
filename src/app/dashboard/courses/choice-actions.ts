"use server";
// A student's own specialisation and language (1120, 1121). The database checks that they are the student's and still open.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

type R = { ok: true; message: string } | { ok: false; error: string };
async function choose(fn: string, args: Record<string, unknown>, message: string): Promise<R> {
  if (!(await getSession())?.school.higherEd) return { ok: false, error: "This is for colleges and universities." };
  const { error } = await (await createClient()).rpc(fn as never, args as never);
  if (error) return { ok: false, error: error.message.length < 140 && !/violates|function/i.test(error.message) ? error.message : "It could not be saved. Try again." };
  revalidatePath("/dashboard/courses");
  return { ok: true, message };
}
export async function chooseSpecialisation(studentId: number, id: number): Promise<R> { return choose("choose_specialisation", { p_student: studentId, p_id: id }, "Your specialisation is saved"); }
export async function chooseLanguage(studentId: number, language: string): Promise<R> { return choose("choose_language", { p_student: studentId, p_language: language }, "Your language is saved"); }
