"use server";
import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError } from "@/lib/act";
import { serviceClient } from "@/lib/service";

// Registered tablets and who may use them (0986). The database decides who may do each thing (office, or the head of the area).
type R = { error?: string; ok?: string; code?: string; expires?: string };
const UUID = /^[0-9a-f-]{36}$/i;
const rpc = async (fn: string, args: Record<string, unknown>) => loose((await getOpsCtx()).db).rpc(fn, args);
const done = (ok: string, extra: Partial<R> = {}): R => { revalidatePath("/tablets"); return { ok, ...extra }; };

export async function saveTablet(input: { id: string | null; name: string; kind: string; unit: number | null; idle: number; pin: "" | "yes" | "no" }): Promise<R> {
  if (input.id && !UUID.test(input.id)) return { error: "Tablet not found." };
  const { error } = await rpc("ops_device_save", { p_id: input.id, p_name: input.name, p_kind: input.kind, p_unit: input.unit, p_idle: input.idle,
    p_pin_required: input.pin === "" ? null : input.pin === "yes" });
  return error ? { error: dbError(error, "Not saved.") } : done("Saved.");
}

export async function tabletCode(id: string): Promise<R> {
  if (!UUID.test(id)) return { error: "Tablet not found." };
  const { data, error } = await rpc("ops_device_code", { p_id: id });
  if (error) return { error: dbError(error, "No code made.") };
  return done("Code made.", { code: String(data?.code ?? ""), expires: String(data?.expires_at ?? "") });
}

export async function stopTablet(id: string): Promise<R> {
  if (!UUID.test(id)) return { error: "Tablet not found." };
  const { error } = await rpc("ops_device_revoke", { p_id: id });
  return error ? { error: dbError(error, "Not stopped.") } : done("Tablet stopped.");
}

export async function savePinSetting(required: boolean): Promise<R> {
  const { error } = await rpc("ops_device_setting_set", { p_pin_required: required });
  return error ? { error: dbError(error, "Not saved.") } : done("Saved.");
}

/** Switch a person on (and set or reset the PIN) or off. The hidden login is made here, once, with no usable password. */
export async function savePerson(input: { staff: number; enabled: boolean; pin: string; months: number | null }): Promise<R> {
  const pin = input.pin.trim();
  if (pin && !/^[0-9]{4}$/.test(pin)) return { error: "The PIN is 4 numbers." };
  const { data: u, error: e0 } = await rpc("ops_device_staff_user", { p_staff: input.staff });
  if (e0 || u?.error) return { error: String(u?.error ?? dbError(e0)) };
  let userId: string | null = u?.user_id ?? null;
  if (input.enabled && !userId) {
    const made = await serviceClient("public").auth.admin.createUser({
      email: `${randomUUID()}@device.campustwin.invalid`, password: randomBytes(48).toString("base64url"), email_confirm: true,
      app_metadata: { device_identity: true }, user_metadata: {},
    });
    if (made.error || !made.data.user) return { error: "The tablet login could not be made. Try again." };
    userId = made.data.user.id;
  }
  const { data, error } = await rpc("ops_device_staff_set", { p_staff: input.staff, p_user: userId, p_enabled: input.enabled, p_pin: pin || null, p_months: input.months });
  if (error) return { error: dbError(error, "Not saved.") };
  return data?.ok ? done(input.enabled ? (pin ? "PIN saved." : "Saved.") : "Switched off.") : { error: "Not saved." };
}
