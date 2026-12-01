import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { stepSession, methodsFor } from "@/lib/second-step-state";
import { Frame } from "../two-step/shared";
import { SetupClient } from "../two-step/setup-client";

export const metadata = { title: "Set up your second step" };
export const dynamic = "force-dynamic";

// Signing in with a password needs a second step: a code from an authenticator app, then 10 backup codes.
// Someone who already has an authenticator must pass it first. There is no fingerprint or passkey in Operations.
export default async function Setup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const s = await stepSession();
  const m = await methodsFor(s.userId);
  if (m.totp > 0 && !s.strong) redirect(`/verify-2step?next=${encodeURIComponent(next)}`);
  if (s.demo) redirect(next);
  // A passkey made in CampusTwin on this same login: Operations does not use it, and the database will not let a new
  // authenticator be added next to it until the office resets the login.
  if (m.totp === 0 && m.passkeys > 0 && !s.strong) {
    return (
      <Frame title="Ask your office" sub="This login has a fingerprint sign-in made in CampusTwin, which Eternity Operations does not use. Ask your office to reset 2-step for this login in CampusTwin, then sign in again and set up an authenticator app.">
        <></>
      </Frame>
    );
  }
  return (
    <Frame title="Set up your second step" sub="Your password alone is not enough to open Eternity Operations. Add a second step now, once.">
      <SetupClient next={next} first={m.totp === 0} />
    </Frame>
  );
}
