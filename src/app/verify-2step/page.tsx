import { redirect } from "next/navigation";
import { currentPerson } from "@/lib/auth/second-step";
import { methodsOf } from "@/lib/auth/passkey";
import { safeNext } from "@/lib/safe-next";
import { AuthShell } from "@/components/auth/shell";
import { VerifyForm } from "./verify-form";

// After the password: prove the second step (passkey or authenticator code), or use a backup code.
export default async function Verify2Step({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const to = safeNext(next);
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent(to)}`);
  if (!p.password || p.done) redirect(to);
  const m = await methodsOf(p.id);
  if (m.totp + m.passkeys === 0) redirect(`/setup-2step?next=${encodeURIComponent(to)}`);
  return (
    <AuthShell title="Confirm it's you" email={p.email}>
      <VerifyForm next={to} passkeys={m.passkeys > 0} totp={m.totp > 0} />
    </AuthShell>
  );
}
