"use client";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { passwordSignIn } from "./actions";

// Email and password go to the server (so wrong tries can be counted); the session cookie is shared across every
// product on the base domain. The second step follows on /verify-2step.
export function LoginForm({ next }: { next: string }) {
  return (
    <ActionForm action={passwordSignIn} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="email" className={labelCls}>Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required className={inputCls} />
      </div>
      <div>
        <label htmlFor="password" className={labelCls}>Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={inputCls} />
      </div>
      <Submit className={`${btnPrimary} w-full`} pending="Signing in">Sign in</Submit>
      <p className="text-[12px] leading-5 text-cx-faint">Signing in with a password needs a second step: a 6-digit code from an authenticator app (Google Authenticator or Microsoft Authenticator).</p>
    </ActionForm>
  );
}
