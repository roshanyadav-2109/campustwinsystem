"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Name or remove the institution's IT coordinator (public.it_coordinator_set, 0970: the main admin or an owner login only).
export async function setItCoordinator(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (!ctx.orgId) return { error: "This campus has no organisation record yet." };
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const on = String(f.get("on") ?? "") === "1";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter the person's email address." };
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_coordinator_set", { p_org: ctx.orgId, p_email: email, p_on: on });
  if (error) return { error: "That did not work. Please try again." };
  if (data?.error) return { error: String(data.error) };
  revalidatePath("/people");
  return { ok: on ? "IT coordinator added." : "IT coordinator removed." };
}
