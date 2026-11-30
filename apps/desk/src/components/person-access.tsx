"use client";
import { useActionState, useState } from "react";
import { personAccess, type AccessResult } from "@/app/(app)/people-access";
import { btnQuiet } from "@/components/ui";

// Sign-in help for one person, for an organisation admin: a one-time "set your password" link for someone with no
// password yet, and "Reset 2-step" for a lost device.
export function PersonAccess({ userId, hasPassword, steps, viaProvider }: { userId: string; hasPassword: boolean; steps: number; viaProvider: boolean }) {
  const [res, run, pending] = useActionState((prev: AccessResult, f: FormData) => personAccess(prev, f), null);
  const [copied, setCopied] = useState(false);
  if (viaProvider) return <p className="mt-1 text-[12px] text-cx-faint">Signs in with Google or Microsoft</p>;
  const act = (action: string, label: string) => (
    <button type="submit" name="action" value={action} disabled={pending} className={btnQuiet}>{label}</button>
  );
  return (
    <form action={run} className="mt-1">
      <input type="hidden" name="user_id" value={userId} />
      <p className="text-[12px] text-cx-faint">
        {hasPassword ? "Has a password" : "No password yet"} · {steps > 0 ? "2-step set up" : "no 2-step yet"}
      </p>
      <div className="mt-0.5 flex flex-wrap gap-x-3">
        {!hasPassword && act("set_password_link", "Make a set-password link")}
        {steps > 0 && act("reset_2step", "Reset 2-step")}
      </div>
      {res?.error && <p role="alert" className="mt-1 text-[12.5px] text-cx-bad">{res.error}</p>}
      {res?.ok && <p role="status" className="mt-1 text-[12.5px] text-cx-text-2">{res.ok}</p>}
      {res?.link && (
        <div className="mt-1 flex items-center gap-2">
          <input readOnly value={res.link} onFocus={(e) => e.currentTarget.select()} aria-label="One-time link" className="w-full min-w-0 rounded-md border border-cx-line-strong bg-cx-raised px-2 py-1 font-mono text-[12px]" />
          <button type="button" className={btnQuiet} onClick={() => { navigator.clipboard?.writeText(res.link!); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
        </div>
      )}
    </form>
  );
}
