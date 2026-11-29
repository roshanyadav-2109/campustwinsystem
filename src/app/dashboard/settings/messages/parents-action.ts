"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function setNotifyGuardians(on: boolean): Promise<string> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_notify_guardians" as never, { p_on: on } as never);
  revalidatePath("/dashboard/settings/messages");
  return error ? "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact)." : on ? "Parents are informed too." : "Only students are informed from now on.";
}
