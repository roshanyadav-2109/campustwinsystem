"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Case actions run with the signed-in person's own session; the database decides who may act (package D, 0353/0354).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const id = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string): ActionResult => { revalidatePath("/cases", "layout"); return { ok }; };
const fail = (m: string): ActionResult => ({ error: friendly(m) });

export async function decideStage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const checklist: Record<string, boolean> = {};
  for (const [k, v] of f.entries()) if (k.startsWith("ck_")) checklist[k.slice(3)] = v === "on";
  const present = str(f, "present");
  const { error } = await loose(db).rpc("case_decide", {
    p_stage: id(f, "stage"), p_outcome: str(f, "outcome") || null, p_reasons: str(f, "reasons") || null,
    p_present: /^\d+$/.test(present) ? Number(present) : null, p_checklist: Object.keys(checklist).length ? checklist : null,
  });
  return error ? fail(error.message) : done("Recorded.");
}

export async function supersedeStage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("case_supersede", { p_stage: id(f, "stage"), p_outcome: str(f, "outcome"), p_reasons: str(f, "reasons"), p_why: str(f, "why") });
  return error ? fail(error.message) : done("A new signed decision was added. The earlier one stays on record.");
}

export async function postNote(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("case_post", { p_ticket: id(f, "ticket"), p_body: str(f, "body"), p_internal: f.get("formal") !== "on", p_formal: f.get("formal") === "on" });
  return error ? fail(error.message) : done(f.get("formal") === "on" ? "Notice added." : "Note added.");
}

export async function addMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("case_member_add", { p_ticket: id(f, "ticket"), p_user: str(f, "user"), p_capacity: str(f, "capacity") || "member", p_reason: str(f, "reason") });
  return error ? fail(error.message) : done("Person named on the case.");
}

export async function removeMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("case_member_remove", { p_ticket: id(f, "ticket"), p_user: str(f, "user"), p_reason: str(f, "reason") || "Removed by the chair" });
  return error ? fail(error.message) : done("Removed from the case.");
}

export async function recuse(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("case_recuse", { p_ticket: id(f, "ticket"), p_reason: str(f, "reason") });
  return error ? fail(error.message) : { ok: "You have stepped back from this case.", go: "/cases" };
}

// 0653: a case under a court challenge is kept (never redacted) while on legal hold
export async function legalHold(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const on = str(f, "on") === "1";
  const { error } = await loose(db).rpc("case_legal_hold", { p_ticket: id(f, "ticket"), p_on: on, p_reason: str(f, "reason") });
  return error ? fail(error.message) : done(on ? "The case is on legal hold." : "The legal hold has ended.");
}

export async function routeCase(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("case_route", { p_ticket: id(f, "ticket"), p_committee: id(f, "committee") });
  return error ? fail(error.message) : done("Routed.");
}
