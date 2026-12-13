import { redirect } from "next/navigation";
import { currentPerson, usableMethods } from "@/lib/auth/second-step";
import { safeNext } from "@/lib/safe-next";
import { AuthShell } from "@/components/auth/shell";
import { SetupForm } from "./setup-form";

// First sign-in with a password: set up the second step (a passkey, or an authenticator app) before anything else.
export default async function Setup2Step({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const to = safeNext(next);
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent(to)}`);
  if (!p.needs) redirect(to);
  if (!p.done) {
    const m = await usableMethods(p.id);
    if (m.totp + m.passkeys > 0) redirect(`/verify-2step?next=${encodeURIComponent(to)}`);
  }
  const fingerprint = (await usableMethods(p.id)).fingerprint;
  return (
    <AuthShell title="Set up your second step" email={p.email}>
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">{p.console
        ? "The CampusTwin console asks every team member for a second step, even after Google or Microsoft. Set up an authenticator app once; the console asks for its code when you sign in."
        : "Your password is the first step. Add a second one so nobody can sign in as you with the password alone."}</p>
      <SetupForm next={to} fingerprint={fingerprint} />
    </AuthShell>
  );
}
