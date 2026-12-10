"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Name or remove the institution's IT coordinator (0970: public.it_coordinator_set; the main admin or an owner login only).
export async function setItCoordinator(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const on = String(f.get("on") ?? "1") === "1";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter the person's email address." };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_coordinator_set", { p_org: ctx.org.id, p_email: email, p_on: on });
  if (error) return { error: "That could not be saved. Try again." };
  const r = data as { ok?: boolean; error?: string } | null;
  if (!r?.ok) return { error: r?.error ?? "Not allowed." };
  revalidatePath("/", "layout");
  return { ok: on ? "IT coordinator added." : "IT coordinator removed." };
}
