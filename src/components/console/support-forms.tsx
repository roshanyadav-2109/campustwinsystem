"use client";
import { useActionState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { addSupportOfficer, requestSupportAccess, logSupportView, type SupportResult } from "@/app/console/support-actions";
import { inputCls, labelCls, btnPrimary } from "@/components/console/ui";

function Msg({ r }: { r: SupportResult }) {
  if (!r) return null;
  return <p role={r.ok ? "status" : "alert"} className={`text-[13px] ${r.ok ? "text-emerald-700" : "text-rose-700"}`}>{r.message}</p>;
}

export function AddOfficerForm() {
  const [r, act, pending] = useActionState(addSupportOfficer, null);
  return (
    <form action={act} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className={labelCls} htmlFor="so-name">Name</label><input id="so-name" name="name" required className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="so-email">Google or Microsoft email</label><input id="so-email" name="email" type="email" required className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="so-phone">Phone (shown to institutions)</label><input id="so-phone" name="phone" className={inputCls} /></div>
      </div>
      <div className="flex items-center gap-3"><button className={btnPrimary} disabled={pending}>Add support officer</button><Msg r={r} /></div>
    </form>
  );
}

export function RequestAccessForm({ schoolId, requestedAt }: { schoolId: number; requestedAt: string | null }) {
  const [r, act, pending] = useActionState(requestSupportAccess, null);
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="schoolId" value={schoolId} />
      <label className="sr-only" htmlFor={`rq-${schoolId}`}>Reason</label>
      <input id={`rq-${schoolId}`} name="note" placeholder="Why you need access (shown to the institution)" className={`${inputCls} min-w-[240px] flex-1`} />
      <button className={btnPrimary} disabled={pending}>{requestedAt ? "Ask again" : "Ask for access"}</button>
      <Msg r={r} />
    </form>
  );
}

// Records each console page a support officer opens (the institution sees it in its access log).
export function SupportBeacon({ schoolId }: { schoolId: number }) {
  const path = usePathname();
  useEffect(() => { void logSupportView(schoolId, path); }, [schoolId, path]);
  return null;
}
