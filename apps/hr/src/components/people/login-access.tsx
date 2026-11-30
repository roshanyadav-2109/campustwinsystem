"use client";
import { useActionState, useState } from "react";
import { btnGhost } from "@/components/ui";
import type { ActionResult } from "@/components/action-form";
import { makeSetPasswordLink, resetTwoStep } from "@/app/(app)/employees/login-actions";

// On an employee's record, for the HR Head and the account owner: a one-time "set your password" link (shown here
// once, valid 24 hours, single use) and a reset of the person's second step for a lost device. Both are logged.
export function LoginAccess({ employeeId }: { employeeId: number }) {
  const [link, makeLink, making] = useActionState(async (p: ActionResult, f: FormData) => makeSetPasswordLink(p, f), null);
  const [reset, doReset, resetting] = useActionState(async (p: ActionResult, f: FormData) => resetTwoStep(p, f), null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="mb-4 rounded-[10px] border border-cx-line bg-cx-card p-4">
      <h2 className="text-[14px] font-semibold text-cx-text">Sign-in help</h2>
      <p className="mt-0.5 text-[12.5px] text-cx-muted">Every use is recorded in the access log.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <form action={makeLink}><input type="hidden" name="employee" value={employeeId} />
          <button disabled={making} className={btnGhost}>{making ? "Making" : "Make a password link"}</button></form>
        <form action={doReset} onSubmit={(e) => { if (!confirm("Remove this person's second step (passkey, authenticator and backup codes)? They will set it up again at their next sign-in.")) e.preventDefault(); }}>
          <input type="hidden" name="employee" value={employeeId} />
          <button disabled={resetting} className={btnGhost}>{resetting ? "Resetting" : "Reset 2-step"}</button>
        </form>
      </div>
      {link?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{link.error}</p>}
      {link?.ok && (
        <div className="mt-3 rounded-md border border-cx-line bg-cx-raised p-3 text-[13px]">
          <p className="text-cx-text-2">Give this link to the person. It works once, for 24 hours, and will not be shown again.</p>
          <p className="mt-2 break-all font-mono text-[12.5px] text-cx-text">{link.ok}</p>
          <button type="button" className={`${btnGhost} mt-2`} onClick={() => { navigator.clipboard?.writeText(link.ok!).then(() => setCopied(true)).catch(() => {}); }}>{copied ? "Copied" : "Copy link"}</button>
        </div>
      )}
      {reset?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{reset.error}</p>}
      {reset?.ok && <p role="status" className="mt-2 text-[13px] text-cx-ok">{reset.ok}</p>}
    </div>
  );
}
