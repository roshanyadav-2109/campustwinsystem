"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// Gate actions (package D): the scan goes through public.ops_gate_scan (0319), hand entries into gate_log under its
// row security (staff of that gate only).
export type ScanResult = { ok: boolean; flagged?: boolean; need_reason?: boolean; message: string; name?: string; detail?: string };

export async function gateScan(unit: number, code: string, direction: "in" | "out", attendance: boolean, reason?: string): Promise<ScanResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { ok: false, message: "You can look here, but not change anything." };
  if (direction !== "in" && direction !== "out") return { ok: false, message: "Choose in or out." };
  const { data, error } = await loose(ctx.db).rpc("ops_gate_scan", { p_unit: unit, p_code: String(code ?? "").slice(0, 300), p_direction: direction, p_mark_attendance: !!attendance, p_reason: reason ? String(reason).slice(0, 150) : null });
  if (error) return { ok: false, message: dbError(error, "Could not read the code.") };
  revalidatePath("/gate", "layout");
  return data as ScanResult;
}

export async function gateManual(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const subject = str(f, "subject"); const direction = str(f, "direction");
  if (!["visitor", "vehicle", "other", "staff", "student"].includes(subject) || !["in", "out"].includes(direction)) return { error: "Choose who and which way." };
  if (!str(f, "label")) return { error: "Write who or what it was." };
  const vehicle = str(f, "vehicle").toUpperCase().slice(0, 20);
  const { error } = await loose(ctx.db).schema("ops").from("gate_log").insert({
    ops_unit_id: intOrNull(str(f, "unit")), direction, subject, label: str(f, "label").slice(0, 120), vehicle_no: vehicle || null, note: str(f, "note").slice(0, 200) || null,
  });
  if (error) return { error: dbError(error, "Could not record.") };
  revalidatePath("/gate", "layout");
  return { ok: "Recorded." };
}
