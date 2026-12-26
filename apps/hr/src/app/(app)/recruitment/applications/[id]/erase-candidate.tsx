"use client";
import { useState } from "react";
import { eraseApplicantConfirmed } from "../../extras-actions";
import { ActionForm, Submit } from "@/components/action-form";
import { btnDanger, btnGhost, inputCls, labelCls } from "@/components/ui";

// Erasing is for good, so it takes a second step: the person types ERASE.
export function EraseCandidate({ applicantId, name }: { applicantId: number; name: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={btnDanger}>Delete this candidate</button>;
  return (
    <ActionForm action={eraseApplicantConfirmed} className="space-y-3">
      <input type="hidden" name="id" value={applicantId} />
      <p role="alert" className="text-[13px] text-cx-text">This deletes {name}, their applications and resumes for good. It cannot be undone.</p>
      <div><label htmlFor="er-confirm" className={labelCls}>Type ERASE to confirm</label>
        <input id="er-confirm" name="confirm" required autoComplete="off" className={inputCls} /></div>
      <div className="flex gap-2">
        <Submit className={btnDanger} pending="Erasing">Erase for good</Submit>
        <button type="button" onClick={() => setOpen(false)} className={btnGhost}>Keep</button>
      </div>
    </ActionForm>
  );
}
