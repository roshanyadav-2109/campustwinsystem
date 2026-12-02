"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function saveMyContactCard(input: { email: string; phone: string; room: string; hours: string; showPhone: boolean; listed: boolean; qualifications: string; specialisation: string; bio: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_my_card" as never, {
    p_email: input.email.slice(0, 120), p_phone: input.phone.slice(0, 20), p_room: input.room.slice(0, 80), p_hours: input.hours.slice(0, 80),
    p_show_phone: input.showPhone, p_in_directory: input.listed, p_qualifications: input.qualifications.slice(0, 200), p_specialisation: input.specialisation.slice(0, 300), p_bio: input.bio.slice(0, 600),
  } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Check the email and phone." };
  revalidatePath("/dashboard/contacts");
  return { ok: true };
}

export async function setFacultyDirectory(on: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_faculty_directory" as never, { p_on: on } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again." };
  revalidatePath("/dashboard/contacts");
  return { ok: true };
}
