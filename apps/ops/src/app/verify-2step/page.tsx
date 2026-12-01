import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { stepSession, methodsFor } from "@/lib/second-step-state";
import { Frame } from "../two-step/shared";
import { VerifyClient } from "../two-step/verify-client";

export const metadata = { title: "Second step" };
export const dynamic = "force-dynamic";

// After a password: type the 6-digit code from the authenticator app (or a backup code). Nothing else opens until this is
// done. Someone with no authenticator yet is sent to set it up; someone already done goes on.
export default async function Verify({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const s = await stepSession();
  if (s.strong) redirect(next);
  const m = await methodsFor(s.userId);
  if (m.totp === 0) redirect(`/setup-2step?next=${encodeURIComponent(next)}`);
  return (
    <Frame title="One more step" sub="Type the 6-digit code from your authenticator app to open Eternity Operations.">
      <VerifyClient codes={m.codes > 0} next={next} />
    </Frame>
  );
}
