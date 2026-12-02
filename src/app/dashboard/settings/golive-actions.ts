"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Hide the "Get ready to go live" card for this institution, or show it again (0800). The database checks who may.
export async function dismissGoLive(show = false): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("golive_dismiss" as never, { p_show: show } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again." };
  revalidatePath("/dashboard/settings");
  return { ok: true };
}
