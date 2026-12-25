"use client";
import { setPinWithLink } from "@/app/set-password/actions";
import { PinPair } from "@/components/auth/pin-pair";

// after: the sign-in page to go to once the PIN is saved (the institution's main address, 0901)
export function SetPasswordForm({ token, after = "/login?pin=set" }: { token: string; after?: string }) {
  return <PinPair label="Save PIN" submit={async (pin, again) => { const r = await setPinWithLink(token, pin, again); return r.ok ? { ok: true, to: after } : r; }} />;
}
