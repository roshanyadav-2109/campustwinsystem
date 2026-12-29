"use server";
import { revalidatePath } from "next/cache";
import { requireIt } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import type { ActionResult } from "@/components/action-form";

// Attendance machines for the IT coordinator (0974). The same database functions as the HR office's page; they check again,
// keep the secret only as a hash and write the access log.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const VENDORS = ["zkteco", "hikvision", "cosec", "biostar", "realtime", "mantra", "other"];
const PAGE = "/it/machines";

async function call(fn: string, args: Record<string, unknown>) {
  const ctx = await requireIt();
  if (ctx.readOnly) return { error: "The plan has ended; nothing can be changed.", data: null as unknown };
  const { data, error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  return { error: error ? fr(error.message) : null, data: data as unknown };
}
const done = (ok: string, go?: string): ActionResult => { revalidatePath(PAGE); return { ok, go }; };
const idOf = (f: FormData) => (/^\d{1,15}$/.test(str(f, "id")) ? Number(str(f, "id")) : null);

export async function itAddMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const vendor = str(f, "vendor");
  if (!VENDORS.includes(vendor)) return { error: "Choose the make." };
  if (!str(f, "name")) return { error: "Give the machine a name." };
  const r = await call("punch_device_add", { p_name: str(f, "name"), p_vendor: vendor, p_serial: str(f, "serial") || null, p_model: str(f, "model") || null,
    p_location: str(f, "location") || null, p_tz: str(f, "tz") || "Asia/Kolkata" });
  if (r.error) return { error: r.error };
  const d = r.data as { token: string; id: number };
  return done("Machine added.", `${PAGE}?secret=${d.token}&m=${d.id}`);
}

export async function itRenameMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(f);
  if (!id) return { error: "Machine not found." };
  const r = await call("punch_device_rename", { p_id: id, p_name: str(f, "name"), p_location: str(f, "location") || null });
  return r.error ? { error: r.error } : done("Saved.");
}

export async function itRenewSecret(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(f);
  if (!id) return { error: "Machine not found." };
  const r = await call("punch_device_rotate", { p_id: id });
  return r.error ? { error: r.error } : done("New secret made. The old one has stopped working.", `${PAGE}?secret=${r.data}&m=${id}`);
}

export async function itSwitchMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const on = str(f, "on") === "1";
  const r = await call("punch_device_set_active", { p_id: idOf(f), p_active: on });
  return r.error ? { error: r.error } : done(on ? "Machine switched on." : "Machine switched off. Its check-ins are refused.");
}

export async function itMachineAddresses(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ips = str(f, "ips").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const r = await call("punch_device_ips", { p_id: idOf(f), p_ips: ips, p_clear_flag: true });
  return r.error ? { error: r.error } : done(ips.length ? "Allowed addresses saved." : "Any address may push for this machine.");
}

export async function itMachineUse(_: ActionResult, f: FormData): Promise<ActionResult> {
  const school = /^\d+$/.test(str(f, "school")) ? Number(str(f, "school")) : null;
  const students = str(f, "students") === "1";
  if (students && !school) return { error: "Choose the campus the machine stands at." };
  const r = await call("punch_device_use", { p_id: idOf(f), p_school: school, p_students: students });
  return r.error ? { error: r.error } : done(students ? "Saved. The campus office sets the machine's place and student settings in Eternity Operations." : "Saved.");
}

export async function itRemoveMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const r = await call("punch_device_remove", { p_id: idOf(f) });
  return r.error ? { error: r.error } : done("Machine removed. Check-ins already received stay in attendance.");
}

// An unknown machine code linked to an employee chosen by number and name (hr.it_employee_codes).
export async function itMapCode(_: ActionResult, f: FormData): Promise<ActionResult> {
  const emp = /^\d+$/.test(str(f, "employee")) ? Number(str(f, "employee")) : null;
  if (!emp) return { error: "Choose the staff member." };
  const r = await call("punch_map_code", { p_code: str(f, "code"), p_employee: emp });
  return r.error ? { error: r.error } : done(`Code linked. ${r.data} waiting punches added to attendance.`);
}
