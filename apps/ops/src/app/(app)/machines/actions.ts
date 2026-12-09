"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// Attendance machines (0910). The database functions check that the caller is the campus office and keep the secret as a hash.
async function office() {
  const ctx = await getOpsCtx();
  if (!ctx.admin || ctx.readOnly) return null;
  return loose(ctx.db);
}
const NO = { error: "Only the campus office can change attendance machines." };
const refresh = () => revalidatePath("/machines", "layout");

export async function addMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  if (!str(f, "name")) return { error: "Give the machine a name." };
  const { data, error } = await db.rpc("ops_machine_add", {
    p_name: str(f, "name"), p_vendor: str(f, "vendor"), p_serial: str(f, "serial") || null, p_model: str(f, "model") || null,
    p_place: str(f, "place"), p_unit: intOrNull(str(f, "unit")), p_mode: str(f, "mode") || "auto", p_tz: str(f, "tz") || "Asia/Kolkata" });
  if (error) return { error: dbError(error, "Machine not added.") };
  const r = data as { id: number; token: string };
  refresh();
  return { ok: "Machine added.", go: `/machines?m=${r.id}&secret=${r.token}` };
}

export async function saveMachine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  const { error } = await db.rpc("ops_machine_save", {
    p_id: Number(str(f, "id")), p_name: str(f, "name"), p_place: str(f, "place"), p_unit: intOrNull(str(f, "unit")),
    p_students: str(f, "students") === "1", p_mode: str(f, "mode") || "auto", p_tz: str(f, "tz") || "Asia/Kolkata" });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: "Saved." };
}

export async function setMachineActive(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  const on = str(f, "on") === "1";
  const { error } = await db.rpc("ops_machine_set_active", { p_id: Number(str(f, "id")), p_on: on });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: on ? "Machine back in use." : "Machine retired. Its punches so far stay." };
}

export async function renewMachineSecret(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  const id = Number(str(f, "id"));
  const { data, error } = await db.rpc("ops_machine_rotate", { p_id: id });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: "New secret made. The old one has stopped working.", go: `/machines?m=${id}&secret=${data}` };
}

export async function saveMachineSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  const by = str(f, "not_arrived_by");
  const { data, error } = await db.rpc("ops_machine_settings_save", {
    p_students_on: str(f, "students_on") === "1", p_mark_day: str(f, "mark_day") === "1", p_match_by: str(f, "match_by"),
    p_repeat_minutes: Number(str(f, "repeat_minutes") || 5), p_tell_arrival: str(f, "tell_arrival") === "1",
    p_not_arrived_by: /^\d{2}:\d{2}$/.test(by) ? by : null, p_tell_not_arrived: str(f, "tell_not_arrived") === "1",
    p_silent_hours: Number(str(f, "silent_hours") || 0) });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: Number(data) > 0 ? `Saved. ${data} waiting punches worked out.` : "Saved." };
}

type MapResult = { mapped: number; punches: number; errors: { code: string; error: string }[] };
const mapMessage = (r: MapResult) =>
  `${r.mapped} code${r.mapped === 1 ? "" : "s"} linked, ${r.punches} waiting punch${r.punches === 1 ? "" : "es"} worked out.` +
  (r.errors.length ? ` Not linked: ${r.errors.slice(0, 5).map((e) => `${e.code} (${e.error})`).join("; ")}${r.errors.length > 5 ? ` and ${r.errors.length - 5} more` : ""}.` : "");

// One code to one student (typed admission / registration number).
export async function mapCode(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  if (!str(f, "code") || !str(f, "admission")) return { error: "Give the machine code and the admission number." };
  const { data, error } = await db.rpc("ops_machine_map", { p_rows: [{ code: str(f, "code"), admission: str(f, "admission") }] });
  if (error) return { error: dbError(error) };
  const r = data as MapResult;
  refresh();
  return r.mapped ? { ok: mapMessage(r) } : { error: r.errors[0]?.error ?? "Not linked." };
}

// A CSV of machine code, admission number (one pair a line; a header line is skipped).
export async function importCodes(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  const file = f.get("file");
  let text = str(f, "text");
  if (file instanceof File && file.size > 0) {
    if (file.size > 512 * 1024) return { error: "The file is too large (512 KB at most)." };
    text = await file.text();
  }
  const rows = text.split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, "")))
    .filter((c) => c.length >= 2 && c[0] && c[1] && !/^(machine|code|user)/i.test(c[0]))
    .map((c) => ({ code: c[0], admission: c[1] }));
  if (!rows.length) return { error: "No lines found. Each line: machine code, admission number." };
  if (rows.length > 2000) return { error: "At most 2,000 lines at a time." };
  const { data, error } = await db.rpc("ops_machine_map", { p_rows: rows });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: mapMessage(data as MapResult) };
}

export async function unmapCode(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await office();
  if (!db) return NO;
  const { error } = await db.rpc("ops_machine_unmap", { p_code: str(f, "code") });
  if (error) return { error: dbError(error) };
  refresh();
  return { ok: "Code unlinked. Punches already counted stay." };
}
