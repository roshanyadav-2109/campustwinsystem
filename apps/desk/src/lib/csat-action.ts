"use server";
import { revalidatePath } from "next/cache";
import { serviceClient } from "@/lib/service";
import { clientIp, lockedFor, failed } from "@/lib/throttle";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// A requester's rating from the tracking page. The tracking token is the only credential; the database checks that the
// request is resolved, allows one rating per request and refuses confidential types that do not collect ratings.
export async function submitCsat(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = String(f.get("token") ?? "");
  const score = Number(f.get("score"));
  if (!/^[0-9a-f-]{36}$/i.test(token)) return { error: "This link is not valid." };
  if (!Number.isInteger(score) || score < 1 || score > 5) return { error: "Choose a rating from 1 to 5." };
  const key = `desk-csat:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return { error: "Too many tries. Please wait a few minutes." };
  await failed(key, 20); // counts every attempt; 20 are free
  const { error } = await serviceClient("desk").rpc("csat_submit", { p_token: token, p_score: score, p_comment: String(f.get("comment") ?? "").slice(0, 1000) || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/t/${token}`);
  return { ok: "Thank you for your feedback." };
}
