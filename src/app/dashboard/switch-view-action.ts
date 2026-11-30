"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Staff who are also a parent here move between the two views (0271). The database refuses a view they do not hold.
export async function switchView(to: "staff" | "guardian"): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("switch_role" as never, { p_role: to } as never);
  redirect("/dashboard");
}
