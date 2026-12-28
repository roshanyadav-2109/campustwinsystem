"use client";
import { useActionState, useState } from "react";
import { signInPassword, type Result } from "@/lib/auth/actions";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";

// Password sign-in runs on the server (it counts wrong tries and locks out repeated guesses), then the person
// confirms a second step (an authenticator code) before anything opens.
export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [state, run, pending] = useActionState(async (prev: Result | null, form: FormData) => {
    const r = await signInPassword(prev, form);
    if (r.go) window.location.assign(r.go);
    return r;
  }, null);
  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="email" className={labelCls}>Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputCls} !h-10 !text-[14px]`} />
      </div>
      <div>
        <label htmlFor="password" className={labelCls}>Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={`${inputCls} !h-10 !text-[14px]`} />
      </div>
      {state?.error && <p role="alert" className="text-[13px] text-cx-bad">{state.error}</p>}
      <button type="submit" disabled={pending} className={`${btnPrimary} !h-10 w-full !text-[14px]`}>{pending ? <><span className="sr-only">Signing in</span><span className="flex gap-1.5" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" style={{ animationDelay: `${i * 160}ms` }} />)}</span></> : "Continue"}</button>
    </form>
  );
}
