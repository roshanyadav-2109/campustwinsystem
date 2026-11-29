"use server";
import { createClient } from "@/lib/supabase/server";

type R = { ok: true } | { ok: false; error: string };

// A mentor's counselling note (the database checks the caller mentors this student).
export async function addMenteeNote(studentId: number, note: string): Promise<R> {
  const text = (note ?? "").trim();
  if (!Number.isInteger(studentId) || studentId <= 0) return { ok: false, error: "Choose a student." };
  if (!text || text.length > 1000) return { ok: false, error: "Write a note of up to 1000 characters." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_mentee_note" as never, { p_student: studentId, p_note: text } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save the note." };
  return { ok: true };
}
