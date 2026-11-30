import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { stepSession, methodsFor } from "@/lib/second-step-state";
import { Frame } from "../two-step/shared";
import { VerifyClient } from "../two-step/verify-client";

export const metadata = { title: "Second step" };
export const dynamic = "force-dynamic";

// After a password: prove it is you with a passkey or an authenticator code. Nothing else opens until this is done.
// Someone with nothing set up yet is sent to set it up; someone already done goes on.
export default async function Verify({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const s = await stepSession();
  if (s.strong) redirect(next);
  const m = await methodsFor(s.userId);
  if (m.totp + m.passkeys === 0) redirect(`/setup-2step?next=${encodeURIComponent(next)}`);
  return (
    <Frame title="One more step" sub="Confirm it is you to open Eternity HR.">
      <VerifyClient passkeys={m.passkeys > 0} totp={m.totp > 0} codes={m.codes > 0} next={next} />
    </Frame>
  );
}
