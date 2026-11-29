"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function saveMyContactCard(input: { staffId?: number | null; email: string; phone: string; room: string; hours: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_contact_card" as never, {
    p_staff: input.staffId ?? null, p_email: input.email.slice(0, 120), p_phone: input.phone.slice(0, 20), p_room: input.room.slice(0, 80), p_hours: input.hours.slice(0, 80),
  } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Check the email and phone." };
  revalidatePath("/dashboard/contacts");
  return { ok: true };
}
