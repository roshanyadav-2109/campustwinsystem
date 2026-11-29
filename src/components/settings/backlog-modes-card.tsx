import { createClient } from "@/lib/supabase/server";
import { BacklogModes } from "@/components/courses/backlog-classes";
import type { ModeRow } from "@/app/dashboard/courses/backlog-actions";

// Settings, Programmes: how each course clears a backlog (loads its own rows).
export async function BacklogModesCard() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("course_backlog_modes" as never);
  return <BacklogModes rows={(data ?? []) as unknown as ModeRow[]} />;
}
