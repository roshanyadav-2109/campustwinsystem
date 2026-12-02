"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type AttStatus = "present" | "absent" | "late" | "leave" | "holiday";

// Save whole-day attendance for a section+date through public.save_day_attendance (0631): one transaction, class teacher
// or office only, no future days, the edit window, and a reason (kept in the change log) when a saved day changes.
export async function saveDailyAttendance(input: {
  sectionId: number;
  yearId: number;
  date: string;
  entries: { studentId: number; status: AttStatus }[];
  reason?: string;
}) {
  if (!input.entries.length) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_day_attendance" as never, {
    p_section: input.sectionId, p_year: input.yearId, p_date: input.date,
    p_entries: input.entries, p_reason: input.reason?.trim() || null,
  } as never);
  if (error) return { ok: false, error: error.message, needReason: /Give a reason/.test(error.message) };
  revalidatePath("/dashboard/attendance");
  return { ok: true };
}
