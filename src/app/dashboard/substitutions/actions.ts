"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

export type Candidate = { staff_id: number; full_name: string; teaches_subject: boolean; teaches_section: boolean; lessons_today: number };
type R = { ok: true; message?: string } | { ok: false; error: string };
const admin = async () => { const s = await getSession(); return s && (s.staffRole === "office" || s.staffRole === "principal") ? s : null; };
const day = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

export async function candidates(date: string, slotId: number): Promise<{ ok: true; list: Candidate[] } | { ok: false; error: string }> {
  if (!(await admin()) || !day(date)) return { ok: false, error: "You don't have permission for this. Open Who to contact to see who handles it." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("substitution_candidates" as never, { p_date: date, p_slot: slotId } as never);
  if (error) return { ok: false, error: "Could not find free teachers." };
  return { ok: true, list: (data ?? []) as unknown as Candidate[] };
}

export async function assign(date: string, slotId: number, staffId: number): Promise<R> {
  const s = await admin();
  if (!s || !day(date)) return { ok: false, error: "Only the office or the principal can assign substitutions." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("substitution" as never)
    .upsert({ on_date: date, slot_id: slotId, substitute_staff_id: staffId, created_by: s.staffId } as never, { onConflict: "on_date,slot_id" });
  if (error) return { ok: false, error: error.message.length < 120 ? error.message : "Could not assign." };
  revalidatePath("/dashboard/substitutions");
  return { ok: true, message: "Assigned. The teacher is told." };
}

export async function unassign(id: number): Promise<R> {
  if (!(await admin())) return { ok: false, error: "You don't have permission for this. Open Who to contact to see who handles it." };
  const supabase = await createClient();
  const { error } = await supabase.schema("acad" as never).from("substitution" as never).delete().eq("id", id);
  if (error) return { ok: false, error: "Could not remove." };
  revalidatePath("/dashboard/substitutions");
  return { ok: true, message: "Removed." };
}

// Every open lesson of the day gets the top suggested teacher, one lesson at a time. Suggestions are
// asked again after each assignment, so a teacher just given a lesson is not given another in that period.
export async function assignAllSuggested(date: string): Promise<{ ok: true; assigned: number; left: number } | { ok: false; error: string }> {
  const s = await admin();
  if (!s || !day(date)) return { ok: false, error: "Only the office or the principal can assign substitutions." };
  const supabase = await createClient();
  const { data } = await supabase.rpc("substitution_needs" as never, { p_date: date } as never);
  const open = ((data ?? []) as unknown as { slot_id: number; substitute_id: number | null }[]).filter((n) => !n.substitute_id);
  let assigned = 0;
  // up to 15 lessons a press (each lesson is two database calls; keeps the request small)
  for (const n of open.slice(0, 15)) {
    const { data: list } = await supabase.rpc("substitution_candidates" as never, { p_date: date, p_slot: n.slot_id } as never);
    const top = ((list ?? []) as unknown as Candidate[])[0];
    if (!top) continue;
    const { error } = await supabase.schema("acad" as never).from("substitution" as never)
      .upsert({ on_date: date, slot_id: n.slot_id, substitute_staff_id: top.staff_id, created_by: s.staffId } as never, { onConflict: "on_date,slot_id" });
    if (!error) assigned++;
  }
  revalidatePath("/dashboard/substitutions");
  return { ok: true, assigned, left: open.length - assigned };
}
