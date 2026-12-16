import { redirect } from "next/navigation";
import { currentPerson } from "@/lib/auth/second-step";
import { needsDeviceName } from "@/lib/auth/fingerprint-scope";
import { safeNext } from "@/lib/safe-next";
import { AuthShell } from "@/components/auth/shell";
import { NameForm } from "./name-form";

// "New device - name this computer". Required for office and position logins, optional for everyone else.
export default async function NameDevicePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const to = safeNext(next);
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent(to)}`);
  if (!p.done) redirect(`/verify-2step?next=${encodeURIComponent(to)}`);
  const plain = !(await needsDeviceName(p.id));
  if (plain) redirect(`/device/check?next=${encodeURIComponent(to)}`);   // students, parents and teachers never name a device
  return (
    <AuthShell title="New device" email={p.email}>
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">{plain
        ? "This computer or phone hasn't signed in to your account before. Give it a name so you can recognise it later, or skip."
        : "This computer hasn't signed in to this login before. Name it, like Accounts office PC, VC office laptop or Registrar desk, so the institution can see which computer used the login."}</p>
      <NameForm next={to} canSkip={plain} />
    </AuthShell>
  );
}
