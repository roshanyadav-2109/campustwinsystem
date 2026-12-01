"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import type { ActionResult } from "@/components/action-form";

// Package D: the student's own offer decisions and opt-out requests. The database checks it is the student's own record and runs
// the placement policy on acceptance; a block comes back as a plain sentence.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };

// a short description of the device that decided (browser family and platform), kept with the decision
async function device(): Promise<string> {
  const ua = (await headers()).get("user-agent") ?? "";
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const p = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "unknown system";
  return `${b} on ${p}`;
}

export async function decideOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, isStudent } = await getCtx();
  if (!isStudent) return { error: "Only the student can decide." };
  const accept = str(f, "decision") === "accept";
  if (str(f, "confirm") !== "yes") return { error: accept ? "Tick the box to confirm you accept this offer." : "Tick the box to confirm you decline this offer." };
  const { error } = await loose(db).rpc("decide_offer", { p_offer: int(f, "id"), p_accept: accept, p_device: await device(), p_on_behalf_reason: null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/offers");
  return { ok: accept ? "Accepted. The placement office has been told." : "Declined." };
}

export async function requestOptOut(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isStudent } = await getCtx();
  if (!isStudent) return { error: "Only a student can ask." };
  const kind = str(f, "kind") === "opt_in" ? "opt_in" : "opt_out";
  const { error } = await loose(db).rpc("request_opt_out", { p_org: org.id, p_reason: str(f, "reason"), p_kind: kind });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/offers");
  return { ok: "Sent to the placement office." };
}

export async function withdrawOptOut(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("withdraw_opt_out", { p_id: int(f, "id") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/offers");
  return { ok: "Request withdrawn." };
}
