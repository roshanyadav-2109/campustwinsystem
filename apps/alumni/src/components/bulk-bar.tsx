"use client";
import { useEffect, useState } from "react";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { btnPrimary } from "@/components/ui";

// One action for many rows. Each row's tick box sits in the list (inside its own row) and joins this form
// through the `form` attribute, so rows can keep their own one-row buttons too.
export function BulkBar({ formId, action, verb, pending }: { formId: string; action: (p: ActionResult, f: FormData) => Promise<ActionResult>; verb: string; pending: string }) {
  const [n, setN] = useState(0);
  const [all, setAll] = useState(0);
  const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${formId}"]`));
  useEffect(() => {
    const count = () => { const b = boxes(); setAll(b.length); setN(b.filter((x) => x.checked).length); };
    count();
    document.addEventListener("change", count);
    return () => document.removeEventListener("change", count);
  });
  const toggle = (on: boolean) => { for (const b of boxes()) b.checked = on; setN(on ? boxes().length : 0); };
  if (!all) return null;
  return (
    <ActionForm id={formId} action={action} className="flex flex-wrap items-center gap-3 border-b border-cx-line bg-cx-raised px-5 py-2.5">
      <label className="flex min-h-10 items-center gap-2 text-[13.5px] text-cx-text-2 sm:min-h-0">
        <input type="checkbox" checked={n > 0 && n === all} onChange={(e) => toggle(e.target.checked)} className="h-5 w-5 accent-cx-text sm:h-4 sm:w-4" /> Select all {all}
      </label>
      <Submit className={btnPrimary} pending={pending}>{n ? `${verb} ${n} selected` : `${verb} selected`}</Submit>
    </ActionForm>
  );
}
