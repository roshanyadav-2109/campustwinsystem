"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import type { ActionResult } from "@/components/action-form";

// Attendance machines. The database functions check the role, keep the secret only as a hash, and write the access log.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const VENDORS = ["zkteco", "hikvision", "cosec", "biostar", "realtime", "mantra", "other"];
const fail = (e: { message: string }): ActionResult => ({ error: fr(e.message) });

export async function addMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can add machines." };
  const vendor = str(f, "vendor");
  if (!VENDORS.includes(vendor)) return { error: "Choose the make." };
  if (str(f, "name").length < 1) return { error: "Give the machine a name." };
  const { data, error } = await loose(db).rpc("punch_device_add", {
    p_org: org.id, p_name: str(f, "name"), p_vendor: vendor, p_serial: str(f, "serial") || null, p_model: str(f, "model") || null,
    p_location: str(f, "location") || null, p_tz: str(f, "tz") || "Asia/Kolkata" });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: "Machine added.", go: `/attendance/machines?secret=${(data as { token: string }).token}&m=${(data as { id: number }).id}` };
}

export async function renewSecret(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change machines." };
  const id = Number(str(f, "id"));
  const { data, error } = await loose(db).rpc("punch_device_rotate", { p_org: org.id, p_id: id });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: "New secret made. The old one has stopped working.", go: `/attendance/machines?secret=${data}&m=${id}` };
}

export async function switchMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change machines." };
  const on = str(f, "on") === "1";
  const { error } = await loose(db).rpc("punch_device_set_active", { p_org: org.id, p_id: Number(str(f, "id")), p_active: on });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: on ? "Machine switched on." : "Machine switched off. Its check-ins are refused." };
}

// Optional allow-list of the addresses a machine may push from (one per line; empty = any). "Clear" also clears the new-address flag.
export async function setMachineAddresses(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change machines." };
  const ips = str(f, "ips").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const { error } = await loose(db).rpc("punch_device_ips", { p_org: org.id, p_id: Number(str(f, "id")), p_ips: ips, p_clear_flag: true });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: ips.length ? "Allowed addresses saved." : "Any address may push for this machine." };
}

// 0910: the campus the machine stands at, and whether students punch on it too (the campus office then sets the place in Operations).
export async function setMachineUse(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can change machines." };
  const school = /^\d+$/.test(str(f, "school")) ? Number(str(f, "school")) : null;
  const students = str(f, "students") === "1";
  if (students && !school) return { error: "Choose the campus the machine stands at." };
  const { error } = await loose(db).rpc("punch_device_use", { p_org: org.id, p_id: Number(str(f, "id")), p_school: school, p_students: students });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: students ? "Saved. The campus office can now set the machine's place and student settings in Eternity Operations." : "Saved." };
}

export async function removeMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can remove machines." };
  const { error } = await loose(db).rpc("punch_device_remove", { p_org: org.id, p_id: Number(str(f, "id")) });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: "Machine removed. Check-ins already received stay in attendance." };
}

export async function mapCode(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isAdmin } = await getCtx();
  if (!isAdmin) return { error: "Only the HR office can link codes." };
  const emp = Number(str(f, "employee"));
  if (!emp) return { error: "Choose the staff member." };
  const { data, error } = await loose(db).rpc("punch_map_code", { p_org: org.id, p_code: str(f, "code"), p_employee: emp });
  if (error) return fail(error);
  revalidatePath("/attendance/machines");
  return { ok: `Code linked. ${data} waiting punches added to attendance.` };
}
