"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Schools (0252): whether students see Fees and Leave themselves (parents handle them by default).
export async function saveStudentMenu(fees: boolean, leave: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_student_views" as never, { p_fees: fees, p_leave: leave } as never);
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}
