"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { startNewYear } from "@/app/dashboard/promotion/actions";
import { useAct } from "@/components/student/records";
import { Btn } from "@/ui/parts";
import { ConfirmDialog } from "@/ui/kit";

// Start the new year (0802): asked once more before it is done; "Start anyway" when the checklist has warnings.
export function StartYearButton({ fromYear, toYear, fromName, toName, warnings }: { fromYear: number; toYear: number; fromName: string; toName: string; warnings: number }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const { pending, run, problem, setProblem } = useAct();
  return (
    <>
      <Btn kind="primary" onClick={() => { setProblem(null); setSure(true); }}>{warnings ? "Start anyway" : `Start ${toName}`}</Btn>
      <ConfirmDialog open={sure} onClose={() => setSure(false)} title={`Start ${toName} for everyone?`} confirm={`Start ${toName}`} busy={pending} error={problem} onConfirm={() => run(() => startNewYear({ fromYear, toYear, force: warnings > 0 }), () => router.push("/dashboard/promotion"))}>
        It becomes the current year for staff, students and parents at once. {fromName} stays readable. It cannot be undone from here; if it was a mistake, ask CampusTwin Support the same day.</ConfirmDialog>
    </>
  );
}
