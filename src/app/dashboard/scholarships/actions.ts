"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// The student and parent side only (the office works in Eternity Finance). Both writes go through database functions (0846)
// that check the student is yours, the scheme is open and the window is on.
type R = { ok: true; message?: string } | { ok: false; error: string };
const PATH = "/dashboard/scholarships";
const clean = (e: { message: string }, f: string) => (e.message.length < 200 && !e.message.includes("violates") ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const isId = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

export async function applyScholarship(input: { schemeId: number; studentId: number; statement: string; docsNote: string }): Promise<R> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Sign in again." };
  if (!isId(input.schemeId) || !isId(input.studentId)) return { ok: false, error: "Choose a scholarship." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("scholarship_apply" as never, { p_scheme: input.schemeId, p_student: input.studentId, p_statement: input.statement.trim().slice(0, 1000) || null, p_docs_note: input.docsNote.trim().slice(0, 500) || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not send the application.") };
  revalidatePath(PATH);
  return { ok: true, message: "Applied. The office will look at it and the answer appears here." };
}

export async function withdrawApplication(id: number): Promise<R> {
  const s = await getSession();
  if (!s || !isId(id)) return { ok: false, error: "Sign in again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("scholarship_withdraw" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not withdraw.") };
  revalidatePath(PATH);
  return { ok: true, message: "Withdrawn." };
}

// 0983: the student (or a school parent) gives the NSP / state portal application id; it lands in Finance for the office to verify.
export async function reportPortalId(input: { windowId: number; studentId: number; appId: string }): Promise<R> {
  const s = await getSession();
  if (!s) return { ok: false, error: "Sign in again." };
  if (!isId(input.windowId) || !isId(input.studentId)) return { ok: false, error: "Choose the scholarship." };
  const id = input.appId.trim().toUpperCase();
  if (!/^[A-Z0-9/_-]{4,60}$/.test(id)) return { ok: false, error: "Enter the application id as the portal shows it." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("scholarship_portal_report" as never, { p_window: input.windowId, p_student: input.studentId, p_app_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the application id.") };
  revalidatePath(PATH);
  return { ok: true, message: "Saved. The scholarship office will verify it on the portal." };
}
