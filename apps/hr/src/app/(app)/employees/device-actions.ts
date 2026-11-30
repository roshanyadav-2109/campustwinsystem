"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { serviceClient } from "@/lib/service";
import { devicesOf } from "@/lib/device-server";
import type { ActionResult } from "@/components/action-form";

// HR Head or owner: sign one computer of a person's login out. The database checks who may and writes the access log.
export async function signOutPersonDevice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const employee = Number(f.get("employee"));
  const device = String(f.get("device") ?? "");
  if (!Number.isInteger(employee) || employee <= 0 || !/^[0-9a-f-]{36}$/i.test(device)) return { error: "Computer not found." };
  if (!(ctx.isHrHead || ctx.isOwner)) return { error: "Only an HR Head or the account owner can do this." };
  const { data: userId, error } = await loose(ctx.db).rpc("device_admin_check", { p_employee: employee });
  if (error || typeof userId !== "string") return { error: friendly(error?.message) };
  const dev = (await devicesOf(userId, null)).find((d) => d.id === device);
  if (!dev) return { error: "Computer not found." };
  const { error: e2 } = await serviceClient("core").rpc("device_revoke" as never, { p_user: userId, p_device: device } as never);
  if (e2) return { error: "Could not sign that computer out. Please try again." };
  await loose(ctx.db).rpc("device_admin_check", { p_employee: employee, p_action: "device_signout", p_device: dev.name ?? "Unnamed device" });
  revalidatePath("/employees");
  return { ok: "Signed out." };
}
