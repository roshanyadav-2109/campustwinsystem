"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type SignInSettings = { methods: string[]; storage_follows: boolean; storage_follows_set: boolean; own_drive: boolean; can_edit: boolean };

export async function getSignInSettings(): Promise<SignInSettings | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("sign_in_settings_get" as never);
  return (data as SignInSettings | null) ?? null;
}

/** Which buttons the institution's sign-in page shows, and whether students' files follow the account they sign in with. */
export async function saveSignInSettings(methods: string[], storageFollows: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("sign_in_settings_set" as never, { p_methods: methods, p_storage_follows: storageFollows } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/settings/sign-in");
  revalidatePath("/login");
  return { ok: true };
}
