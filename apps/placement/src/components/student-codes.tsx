"use client";
import { useActionState } from "react";
import type { ActionResult } from "@/components/action-form";
import { btnGhost } from "@/components/ui";

type Code = { student_id: number; roll_number: string; full_name: string; email: string; code: string };
type Res = (ActionResult & { codes?: Code[] }) | null;

// Issues one-time claim codes for the given students and shows them once, with a CSV to download.
// Wraps the student checkboxes of the list (children) so the office can tick several rows.
export function StudentCodes({ action, children, single }: { action: (p: Res, f: FormData) => Promise<Res>; children?: React.ReactNode; single?: number }) {
  const [state, run, pending] = useActionState<Res, FormData>(action, null);
  const csv = state?.codes?.length
    ? "data:text/csv;charset=utf-8," + encodeURIComponent("Roll number,Name,Email,Code\n" + state.codes.map((c) => [c.roll_number, c.full_name, c.email, c.code].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n") + "\n")
    : null;
  return (
    <form action={run}>
      {single && <input type="hidden" name="student" value={single} />}
      {children}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={btnGhost}>{pending ? "Making codes" : single ? "Make a sign-in code" : "Make sign-in codes for ticked students"}</button>
        <span className="text-[12px] text-cx-muted">A student signs in with their institution email, opens /claim and types roll number + code. A new code replaces the old one.</span>
      </div>
      {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}
      {state?.codes && state.codes.length > 0 && (
        <div role="status" className="mt-3 rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[13px]">
          <p className="font-medium text-cx-text">{state.ok}</p>
          <ul className="mt-2 space-y-0.5 font-mono text-[12.5px]">{state.codes.map((c) => <li key={c.student_id}>{c.roll_number} · {c.full_name} · {c.code}</li>)}</ul>
          {csv && <a href={csv} download="claim-codes.csv" className="mt-2 inline-block text-cx-link hover:underline">Download as CSV</a>}
        </div>
      )}
    </form>
  );
}
