import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

/** The least attendance this institution asks for, in percent (Settings, Attendance rules). 75 until somebody sets another. */
export const attendanceMinimum = cache(async (): Promise<number> => {
  const session = await getSession();
  if (!session) return 75;
  const { data } = await (await createClient()).from("school").select("attendance_minimum" as "id").eq("id", session.schoolId).maybeSingle();
  return Number((data as unknown as { attendance_minimum?: number } | null)?.attendance_minimum ?? 75) || 75;
});
