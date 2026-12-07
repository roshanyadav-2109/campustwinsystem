"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Giving up a reservation (the student, the parent or the library) and marking one collected (the library).
// Reserving is in opac-actions.ts. The database checks who may do each (cancel_hold, collect_hold).
type R = { ok: true; message?: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);
const PATH = "/dashboard/library";
async function rpc(name: string, args: Record<string, unknown>, ok: string, fail: string): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(name as never, args as never);
  if (error) return { ok: false, error: clean(error, fail) };
  revalidatePath(PATH, "layout");
  return { ok: true, message: ok };
}
export const cancelHold = async (id: number) => rpc("cancel_hold", { p_id: id }, "Cancelled.", "Could not cancel.");
export const collectHold = async (id: number) => rpc("collect_hold", { p_id: id }, "Collected.", "Could not save.");
