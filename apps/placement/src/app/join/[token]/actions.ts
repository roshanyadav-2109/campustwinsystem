"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";
import { ORG_COOKIE } from "@/lib/context";
import { inviteGate, prepareLogin, passwordToken, holdJoin, JOIN_COOKIE } from "@/lib/gate";
import { clientIp, lockedFor, failed } from "@/lib/throttle";
import { GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import type { ActionResult } from "@/components/action-form";

// A company's HR person opens the invitation link the placement office made. Before sign-in the gate only prepares a login for the
// invited email (plc.invite_gate); after a proven sign-in with that email, package E's plc.recruiter_invite_accept links it.
const TOKEN = /^rinv_[0-9a-f]{48}$/;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const GONE = "This invitation is not valid any more. Ask the placement office for a new one.";

async function gate(token: string) {
  const key = `plcjoin:${await clientIp()}`;
  if ((await lockedFor(key)) > 0) return null;
  const g = TOKEN.test(token) ? await inviteGate(token) : { ok: false };
  if (!g.ok) { await failed(key, 20); return null; }
  return g;
}

export async function joinProvider(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = str(f, "token"), method = str(f, "method");
  if ((method === "google" && !GOOGLE_ON()) || (method === "microsoft" && !MICROSOFT_ON()) || !["google", "microsoft"].includes(method)) return { error: "That sign-in is not available here." };
  const g = await gate(token);
  if (!g || !(await prepareLogin(g))) return { error: GONE };
  return { go: `/auth/${method}/start?next=${encodeURIComponent(`/join/${token}`)}` };
}

export async function joinPassword(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = str(f, "token");
  const g = await gate(token);
  if (!g) return { error: GONE };
  const t = await passwordToken(g, () => inviteGate(token), "invite");
  if (!t) return { error: "A password cannot be set up for this email here (it already has a login, or it is used elsewhere). Sign in with Google or Microsoft using this email, or with your existing password, then open the invitation link again." };
  await holdJoin(token);
  return { go: `/set-password/${t}` };
}

export async function joinAccept(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = str(f, "token");
  if (!TOKEN.test(token)) return { error: GONE };
  const db = await createClient();
  const { data: c } = await db.auth.getClaims();
  if (!c?.claims?.sub) return { go: `/login?next=${encodeURIComponent(`/join/${token}`)}` };
  if (await isPending(c.claims as never)) return { go: `/verify-2step?next=${encodeURIComponent(`/join/${token}`)}` };
  const { data, error } = await loose(db).rpc("recruiter_invite_accept", { p_token: token });
  if (error) return { error: error.message.length < 200 ? error.message : "That could not be done. Please try again." };
  const r = (data ?? {}) as { error?: string; org_id?: string };
  if (r.error || !r.org_id) return { error: r.error ?? GONE };
  (await cookies()).delete(JOIN_COOKIE);
  (await cookies()).set(ORG_COOKIE, r.org_id, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/home" };
}
