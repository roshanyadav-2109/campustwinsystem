import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { stepSession, methodsFor } from "@/lib/second-step-state";
import { Frame } from "../two-step/shared";
import { SetupClient } from "../two-step/setup-client";

export const metadata = { title: "Set up your second step" };
export const dynamic = "force-dynamic";

// Signing in with a password needs a second step. Set it up here: a passkey (recommended) or an authenticator app,
// then 10 backup codes. Someone who already has a second step must pass it first.
export default async function Setup({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const s = await stepSession();
  const m = await methodsFor(s.userId);
  const has = m.totp + m.passkeys > 0;
  if (has && !s.strong) redirect(`/verify-2step?next=${encodeURIComponent(next)}`);
  if (s.demo) redirect(next);
  return (
    <Frame title="Set up your second step" sub="Your password alone is not enough to open Eternity HR. Add a second step now, once.">
      <SetupClient next={next} first={!has} />
    </Frame>
  );
}
