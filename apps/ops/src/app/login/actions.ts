"use server";
import { createClient } from "@/lib/supabase";
import { clientIp, lockedFor, failed, cleared, waitText } from "@/lib/auth-gate";
import { safeNext } from "@/lib/safe-next";
import type { ActionResult } from "@/components/action-form";

// Email and password sign-in runs on the server so failures can be counted: five wrong tries for one email, or thirty
// from one address, lock it for 15 minutes, doubling each time (up to 6 hours). The wrong-password answer is the same
// whether or not the email has an account. After the password, the person still has to pass the second step
// (see /verify-2step); the proxy and every page check that on the server.
export async function passwordSignIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const password = String(f.get("password") ?? "");
  const next = safeNext(String(f.get("next") ?? ""));
  if (!email || !password || email.length > 200 || password.length > 256) return { error: "Enter your email and password." };

  const ip = await clientIp();
  const wait = Math.max(await lockedFor("pw:" + email), await lockedFor("pwip:" + ip));
  if (wait > 0) return { error: waitText(wait) };

  const db = await createClient();
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    await failed("pw:" + email, 5);
    await failed("pwip:" + ip, 30);
    return { error: "That email and password do not match an account." };
  }
  await cleared("pw:" + email);
  return { go: `/verify-2step?next=${encodeURIComponent(next)}` };
}
