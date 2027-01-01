"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// A notice to one student (1111). The database decides who may write to whom, and who may read it.
type Res = { ok: true; message?: string } | { ok: false; error: string };
export type FoundStudent = { id: number; name: string; number: string | null; class_label: string | null };
const said = (e: { code?: string; message: string }, fallback: string) => (e.code === "P0001" && e.message.length < 200 ? e.message : `${fallback} Try again.`);

export async function findStudents(q: string): Promise<{ ok: true; rows: FoundStudent[] } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("private_notice_students" as never, { p_q: q } as never);
  return error ? { ok: false, error: "Search isn't working right now. Please try again." } : { ok: true, rows: (data ?? []) as unknown as FoundStudent[] };
}
export async function sendPrivateNotice(student: number, title: string, body: string, parents: boolean): Promise<Res> {
  const { error } = await (await createClient()).rpc("private_notice_send" as never, { p_student: student, p_title: title, p_body: body, p_parents: parents } as never);
  if (error) return { ok: false, error: said(error, "It was not sent.") };
  revalidatePath("/dashboard/announcements");
  return { ok: true, message: "Sent" };
}
export async function seenPrivateNotice(id: number): Promise<void> {
  await (await createClient()).rpc("private_notice_seen" as never, { p_id: id } as never);
}
export async function takeBackPrivateNotice(id: number): Promise<Res> {
  const { error } = await (await createClient()).rpc("private_notice_take_back" as never, { p_id: id } as never);
  if (error) return { ok: false, error: said(error, "Couldn't take it back. Please try again.") };
  revalidatePath("/dashboard/announcements");
  return { ok: true, message: "Taken back" };
}
