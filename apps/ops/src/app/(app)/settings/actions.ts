"use server";
import { revalidatePath } from "next/cache";
import { actor, done, dbError, str } from "@/lib/act";
import { AREAS } from "@/lib/ops-labels";
import type { ActionResult } from "@/components/action-form";

// Switch an Operations area on or off for the institution (0424 public.opsg_set_area: office, principal, ERP coordinator,
// Operations Head; audited; demo logins refused; hostel, transport and library only off here).
export async function setArea(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const area = str(f, "area");
  if (!(AREAS as readonly string[]).includes(area)) return { error: "Unknown area." };
  const on = str(f, "on") === "1";
  const { error } = await a.ldb.rpc("opsg_set_area", { p_area: area, p_on: on });
  if (error) return { error: dbError(error) };
  revalidatePath("/", "layout");
  return done(on ? "Switched on." : "Switched off.");
}
