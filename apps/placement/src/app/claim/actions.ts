"use server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { loose } from "@/lib/loose";
import { ORG_COOKIE } from "@/lib/context";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// A signed-in person links their login to their student record: roll number + the code the placement office gave them.
// The database checks that the record's email is this login's proven email, counts wrong tries and throttles (plc.claim_my_record).
export async function claimRecord(_: ActionResult, f: FormData): Promise<ActionResult> {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  if (!claims?.claims?.sub) return { error: "Please sign in first." };
  if (await isPending(claims.claims as never)) return { error: "Finish the second step of sign-in first." };
  const roll = String(f.get("roll") ?? "").trim().slice(0, 40);
  const code = String(f.get("code") ?? "").replace(/\s+/g, "").slice(0, 12);
  if (!roll || !code) return { error: "Give your roll number and the code." };
  const { data, error } = await loose(db).rpc("claim_my_record", { p_roll: roll, p_code: code });
  if (error) return { error: friendly(error.message) };
  if (data?.unproven) return { error: "Sign in with Google or Microsoft using your institution email, then try again." };
  if (!data?.ok) return { error: "That did not match. Check the roll number and the code, and that you signed in with the email the institution has for you." };
  (await cookies()).set(ORG_COOKIE, String(data.org_id), { path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 365 });
  return { ok: "Your record is linked.", go: "/s/profile" };
}
