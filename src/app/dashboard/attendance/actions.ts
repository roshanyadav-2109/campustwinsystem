"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getHolidayFor } from "@/lib/data/attendance";

export type AttStatus = "present" | "absent" | "late" | "leave" | "holiday";

// Save whole-day attendance for a section+date through public.save_day_attendance (0631): one transaction, class teacher
// or office only, no future days, the edit window, and a reason (kept in the change log) when a saved day changes.
export async function saveDailyAttendance(input: {
  sectionId: number;
  yearId: number;
  date: string;
  entries: { studentId: number; status: AttStatus }[];
  reason?: string;
  /** The teacher said this Sunday was a working day. */
  confirmDayOff?: boolean;
}) {
  if (!input.entries.length) return { ok: true };
  // Sundays and calendar holidays (tester issue 15): a calendar holiday can only be saved as a holiday; a Sunday is marked
  // only when the teacher confirms it was a working day.
  const marked = input.entries.some((e) => e.status !== "holiday");
  if (marked && /^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    const off = await dayOffNote(input.sectionId, input.date);
    if (off?.holiday) return { ok: false, error: `${off.holiday} is a holiday in the calendar. Save the day as a holiday, or change the calendar first.` };
    if (off?.sunday && !input.confirmDayOff) return { ok: false, error: "This is a Sunday. Save attendance only if it was a working day.", needConfirm: true };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_day_attendance" as never, {
    p_section: input.sectionId, p_year: input.yearId, p_date: input.date,
    p_entries: input.entries, p_reason: input.reason?.trim() || null,
  } as never);
  if (error) return { ok: false, error: error.message, needReason: /Give a reason/.test(error.message) };
  revalidatePath("/dashboard/attendance");
  return { ok: true };
}

/** Is this a day off for this section: a calendar holiday (its name) or a Sunday? Null on an ordinary working day. */
export async function dayOffNote(sectionId: number | null, date: string): Promise<{ holiday: string | null; sunday: boolean } | null> {
  const sunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
  const holiday = sectionId ? await getHolidayFor(sectionId, date) : null;
  return holiday || sunday ? { holiday, sunday } : null;
}
