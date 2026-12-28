"use client";
import { useActionState, useState } from "react";
import { Icon } from "@/components/icons";
import { signInPassword, type Result } from "@/lib/auth/actions";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";

// Password sign-in runs on the server (it counts wrong tries and locks out repeated guesses), then the person
// confirms a second step (an authenticator code) before anything opens.
export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState(""), [see, setSee] = useState(false);
  const [state, run, pending] = useActionState(async (prev: Result | null, form: FormData) => {
    const r = await signInPassword(prev, form);
    if (r.go) window.location.assign(r.go);
    return r;
  }, null);
  return (
    <form action={run} className="space-y-5">
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="email" className={`${labelCls} !text-[14px] !font-semibold`}>Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputCls} !h-[42px] !text-[15px]`} placeholder="Enter your email" />
      </div>
      <div>
        <label htmlFor="password" className={`${labelCls} !text-[14px] !font-semibold`}>Password</label>
        <div className="relative">
          <input id="password" name="password" type={see ? "text" : "password"} autoComplete="current-password" required placeholder="Enter your password" className={`${inputCls} !h-[42px] !pr-11 !text-[15px]`} />
          <button type="button" aria-label={see ? "Hide password" : "Show password"} onClick={() => setSee(!see)} className="absolute right-1 top-1 flex h-[34px] w-9 items-center justify-center rounded-md text-cx-text-2 hover:bg-cx-hover"><Icon name={see ? "eye-off" : "eye"} size={18} /></button>
        </div>
      </div>
      {state?.error && <p role="alert" className="text-[13px] text-cx-bad">{state.error}</p>}
      <button type="submit" disabled={pending} className={`${btnPrimary} !h-11 w-full !text-[15px] !font-semibold`}>{pending ? <><span className="sr-only">Signing in</span><span className="flex gap-1.5" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" style={{ animationDelay: `${i * 160}ms` }} />)}</span></> : "Log in"}</button>
    </form>
  );
}
