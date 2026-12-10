"use client";
import { useActionState, useState } from "react";
import { helpPerson, type HelpResult } from "./actions";
import { btnQuiet } from "@/components/ui";

// Set-password link (no password yet) and 2-step reset for one login. The link is shown once, to copy and hand over.
export function HelpButtons({ userId, hasPassword, steps }: { userId: string; hasPassword: boolean; steps: number }) {
  const [res, run, pending] = useActionState((prev: HelpResult, f: FormData) => helpPerson(prev, f), null);
  const [copied, setCopied] = useState(false);
  return (
    <form action={run}>
      <input type="hidden" name="user_id" value={userId} />
      <div className="flex flex-wrap gap-x-3">
        {!hasPassword && <button type="submit" name="action" value="set_password_link" disabled={pending} className={btnQuiet}>Set-password link</button>}
        {steps > 0 && <button type="submit" name="action" value="reset_2step" disabled={pending} className={btnQuiet}>Reset 2-step</button>}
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
