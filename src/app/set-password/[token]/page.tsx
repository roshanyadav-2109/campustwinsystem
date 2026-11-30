import { coreClient } from "@/lib/auth/core-client";
import { AuthShell } from "@/components/auth/shell";
import { SetPasswordForm } from "./set-password-form";

// The one-time link an institution gives a new person: choose a password. Then sign in and set up your fingerprint.
export default async function SetPassword({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = /^[0-9a-f]{48}$/.test(token) ? await coreClient().rpc("password_set_peek", { p_token: token }) : { data: null };
  if (!data) {
    return (
      <AuthShell title="This link doesn't work">
        <p className="mt-3 text-[14px] leading-6 text-cx-text-2">It may have been used already, or it is more than 24 hours old, or you already have a password. Ask your institution&apos;s office for a new link, or sign in.</p>
        <a href="/login" className="mt-6 flex h-10 w-full items-center justify-center rounded-md bg-cx-text text-[14px] font-medium text-white hover:bg-black">Go to sign in</a>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Set your password">
      <p className="mt-2 text-[14px] leading-6 text-cx-text-2">Choose a password of at least 10 characters. Next you will sign in and set up your fingerprint (or an authenticator app) as your second step.</p>
      <SetPasswordForm token={token} />
    </AuthShell>
  );
}
