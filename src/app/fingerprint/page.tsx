import { redirect } from "next/navigation";
import { currentPerson } from "@/lib/auth/second-step";
import { methodsOf } from "@/lib/auth/passkey";
import { plainPerson, OFFICE_LOGIN_TEXT } from "@/lib/auth/fingerprint-scope";
import { safeNext } from "@/lib/safe-next";
import { AuthShell } from "@/components/auth/shell";
import { AddForm } from "./add-form";

// "Add fingerprint sign-in": from the profile menu. For anyone signed in (Google, Microsoft or password + second step).
export default async function FingerprintPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const to = safeNext(next);
  const p = await currentPerson();
  if (!p) redirect(`/login?next=${encodeURIComponent("/fingerprint")}`);
  if (!p.done) redirect(`/verify-2step?next=${encodeURIComponent("/fingerprint")}`);
  const plain = !p.demo && (await plainPerson(p.id));
  const count = !plain ? 0 : (await methodsOf(p.id)).passkeys;
  return (
    <AuthShell title="Fingerprint sign-in" email={p.email}>
      {!plain ? (
        <p className="mt-2 text-[14px] leading-6 text-cx-text-2">{p.demo ? "Demo accounts are shared, so fingerprint sign-in isn't available for them." : OFFICE_LOGIN_TEXT}</p>
      ) : (
        <>
          <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Sign in with your fingerprint or face, with no password and no email. Set it up once on each phone or laptop you use. On a computer with a phone nearby, the browser can show a QR code to use the phone instead.</p>
          <AddForm next={to} count={count} />
        </>
      )}
    </AuthShell>
  );
}
