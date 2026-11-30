"use client";
import { useActionState } from "react";
import { checkStatus, type StatusResult } from "./actions";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export function StatusForm({ sub }: { sub: string }) {
  const [state, run, pending] = useActionState((prev: StatusResult, f: FormData) => checkStatus(sub, prev, f), { state: "idle" } as StatusResult);
  return (
    <div className="space-y-4">
      <form action={run} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="st-email" className={labelCls}>Email you applied with</label><input id="st-email" name="email" type="email" required maxLength={200} autoComplete="email" className={inputCls} /></div>
          <div><label htmlFor="st-ref" className={labelCls}>Reference you were given</label><input id="st-ref" name="ref" required maxLength={20} autoComplete="off" className={`${inputCls} uppercase`} /></div>
        </div>
        <button type="submit" disabled={pending} className={btnPrimary}>{pending ? "Checking" : "Check status"}</button>
      </form>
      <div aria-live="polite">
        {state.state === "found" && (
          <div className="rounded-[10px] border border-cx-line bg-cx-card p-5">
            <p className="text-[15px] font-semibold text-cx-text">{state.post}</p>
            <p className="mt-1 text-[14px] text-cx-text">{state.status}</p>
            <p className="mt-1 text-[12.5px] text-cx-muted">Applied {fmtDate(state.appliedOn)} · last change {fmtDate(state.updatedOn)}</p>
            {state.interviews.length > 0 && (
              <div className="mt-3 border-t border-cx-line pt-3">
                <p className="text-[13px] font-medium text-cx-text">Your interview{state.interviews.length > 1 ? "s" : ""}</p>
                <ul className="mt-1 space-y-1.5 text-[13.5px] text-cx-text">
                  {state.interviews.map((i, n) => (
                    <li key={n}>
                      {i.round ? `${i.round}: ` : ""}{new Date(i.when).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })} IST, {i.minutes} minutes
                      {i.venue ? `, ${i.venue}` : ""}
                      {i.link && <> · <a href={i.link} target="_blank" rel="noopener noreferrer" className="text-cx-link underline">Join the video meeting</a></>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {state.state === "none" && <p className="text-[13.5px] text-cx-muted">We could not find an application with those details. Check the email and the reference and try again.</p>}
        {state.state === "limited" && <p className="text-[13.5px] text-cx-muted">Too many tries. Please try again in an hour.</p>}
      </div>
    </div>
  );
}
