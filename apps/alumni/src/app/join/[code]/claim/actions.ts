"use server";
import { createClient as createJs } from "@supabase/supabase-js";
import { clientIp } from "@/lib/throttle";
import type { ActionResult } from "@/components/action-form";

// Claiming an existing record: the answer never says whether a record matched. A real match makes a code only the alumni office can see.
const svc = () => createJs(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, db: { schema: "alum" } });
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function orgOf(code: string): Promise<string | null> {
  if (!/^[a-z0-9]{6,20}$/.test(code)) return null;
  const { data } = await svc().from("settings").select("org_id, join_open").eq("join_code", code).maybeSingle();
  return data?.join_open ? data.org_id : null;
}

export async function startClaim(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (s(f, "website")) return { ok: "Thank you." };
  const org = await orgOf(s(f, "code"));
  if (!org) return { error: "This link is not valid or is closed." };
  const email = s(f, "email").toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email." };
  const { error } = await svc().rpc("claim_start", { p_org: org, p_name: s(f, "full_name"), p_email: email, p_roll: s(f, "roll_number") || null, p_phone4: s(f, "phone4") || null, p_key: await clientIp() });
  if (error) return { error: error.message.startsWith("Too many") ? error.message : "Your request could not be sent. Please try again later." };
  return { ok: "Thank you. If your details match a record, the alumni office will give you a six-digit code. Enter it below." };
}

export async function finishClaim(_: ActionResult, f: FormData): Promise<ActionResult> {
  const org = await orgOf(s(f, "code"));
  if (!org) return { error: "This link is not valid or is closed." };
  const { data, error } = await svc().rpc("claim_complete", { p_org: org, p_email: s(f, "email").toLowerCase(), p_code: s(f, "claim_code"), p_key: await clientIp() });
  if (error) return { error: error.message.startsWith("Too many") ? error.message : "That did not work. Please try again later." };
  return data ? { ok: "Done. Sign in with Google or Microsoft using this email.", go: "/login" } : { error: "The code or email is not right, or the code has expired. Ask the alumni office." };
}
