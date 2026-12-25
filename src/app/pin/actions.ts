"use server";
import { cookies, headers } from "next/headers";
import { safeNext } from "@/lib/safe-next";
import { createAuthClient } from "@/lib/supabase/server";
import { coreClient } from "@/lib/auth/core-client";
import { currentDeviceHash } from "@/lib/auth/device";
import { PIN_DUE_COOKIE, pinProblem, pinSetter, trustPinDevice } from "@/lib/auth/pin";
import { logSignInAttempt } from "@/lib/access-log";

type Fail = { ok: false; error: string };

export async function setMyPin(pin: string, again: string, next: string): Promise<{ ok: true; to: string } | Fail> {
  const who = await pinSetter();
  if (!who) return { ok: false, error: "Sign in again to continue." };
  const v = String(pin ?? "").trim();
  if (v !== String(again ?? "").trim()) return { ok: false, error: "The two PINs are not the same." };
  const problem = pinProblem(v);
  if (problem) return { ok: false, error: problem };
  const { error } = await coreClient().rpc("pin_set" as never, { p_user: who.p.id, p_pin: v } as never);
  if (error) return { ok: false, error: /6 digits|too easy/.test(error.message) ? error.message : "The PIN couldn't be saved. Try again." };
  const h = await headers();
  await logSignInAttempt({ headers: h }, { ok: true, email: who.p.email, userId: who.p.id, provider: "pin", reason: "pin_set" });
  (await cookies()).delete(PIN_DUE_COOKIE);   // the PIN that was asked for is saved

  if (!who.signedIn) {
    // a password alone never confirms a device: sign in again with the PIN (a new browser is confirmed with Google / Microsoft)
    await (await createAuthClient()).auth.signOut();
    return { ok: true, to: "/login?pin=set" };
  }
  // already signed in safely on this browser: it is remembered for PIN sign-in
  const hash = await currentDeviceHash();
  if (hash) await trustPinDevice(who.p.id, hash, "pin_set", h.get("user-agent"));
  return { ok: true, to: safeNext(next) };
}

/** After the email on the sign-in page: does this email already have a PIN? (1062 core.pin_known; unknown emails say no) */
export async function pinKnown(email: string): Promise<boolean> {
  const e = String(email ?? "").trim().slice(0, 320);
  if (!/\S+@\S+\.\S+/.test(e)) return false;
  const { data } = await coreClient().rpc("pin_known" as never, { p_email: e } as never);
  return data === true;
}
