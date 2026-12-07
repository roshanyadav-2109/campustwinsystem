"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Library OPAC writes for members (0847): reserving. E-resources and the public switch are managed in Eternity Operations. Each goes through a database function that checks who may do it;
// these only check the shape of what was typed.
type R = { ok: true; message?: string; id?: number } | { ok: false; error: string };
const PATH = "/dashboard/library";
const clean = (e: { message: string }, f: string) => (e.message.length < 200 && !/violates|function|relation|column|schema/.test(e.message) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const isId = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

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
