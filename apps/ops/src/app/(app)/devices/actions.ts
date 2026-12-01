"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { serviceClient } from "@/lib/service";
import { thisDeviceHash } from "@/lib/device-server";
import type { ActionResult } from "@/components/action-form";

const UUID = /^[0-9a-f-]{36}$/i;

export async function renameDevice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  const id = String(f.get("device") ?? "");
  const name = String(f.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (!UUID.test(id)) return { error: "Computer not found." };
  if (name.length < 2 || name.length > 60) return { error: "Give it a name of 2 to 60 letters." };
  const { data } = await serviceClient("core").rpc("device_rename" as never, { p_user: ctx.userId, p_device: id, p_name: name } as never);
  if (data !== true) return { error: "The name could not be saved." };
  revalidatePath("/devices");
  return { ok: "Name saved." };
}

export async function signOutDevice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  const id = String(f.get("device") ?? "");
  if (!UUID.test(id)) return { error: "Computer not found." };
  const { error } = await serviceClient("core").rpc("device_revoke" as never, { p_user: ctx.userId, p_device: id } as never);
  if (error) return { error: "Could not sign that computer out. Please try again." };
  revalidatePath("/devices");
  return { ok: "Signed out. It can stay open for a few minutes at most." };
}

export async function signOutOthers(): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  const { error } = await serviceClient("core").rpc("device_revoke_others" as never, { p_user: ctx.userId, p_keep_key_hash: await thisDeviceHash() } as never);
  if (error) return { error: "Could not sign the others out. Please try again." };
  revalidatePath("/devices");
  return { ok: "All other computers are signed out." };
}
