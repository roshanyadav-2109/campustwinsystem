"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type SignInSettings = { methods: string[]; can_edit: boolean };

export async function getSignInSettings(): Promise<SignInSettings | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("sign_in_settings_get" as never);
  return (data as SignInSettings | null) ?? null;
}

/** Which buttons the institution's sign-in page shows. */
export async function saveSignInSettings(methods: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("sign_in_settings_set" as never, { p_methods: methods, p_storage_follows: false } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/settings/sign-in");
  revalidatePath("/login");
  return { ok: true };
}
