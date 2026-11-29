"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// A person's own choice, per kind of message: straight away, in the evening digest, or in the app only.
export type Pref = { event_key: string; label: string; urgent: boolean; mode: "immediate" | "digest" | "off" };

export async function setPref(event: string, mode: Pref["mode"]): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (!["immediate", "digest", "off"].includes(mode)) return { ok: false, error: "Choose how you are told." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_notification_pref" as never, { p_event: event, p_mode: mode } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/notifications");
  return { ok: true, message: "Saved." };
}
