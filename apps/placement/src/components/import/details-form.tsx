"use client";
import { useActionState, useState } from "react";
import { saveDetails, saveQuestionDetails } from "@/app/(app)/office/import/actions";
import { Section, btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

// Columns of an earlier software's file that have no field of their own, edited in one save.
export function DetailsForm({ record, rows, canEdit, question }: { question?: boolean; record: number; rows: { id: number; heading: string; value: string }[]; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [state, run, pending] = useActionState(async (prev: { error?: string; ok?: string } | null, f: FormData) => {
    const r = await (question ? saveQuestionDetails : saveDetails)(prev, f);
    if (r.ok) setEditing(false);
    return r;
  }, null);
  return (
    <div className="mt-4">
      <Section title="From your earlier software" right={canEdit && !editing ? <button type="button" className={btnGhost} onClick={() => setEditing(true)}>Edit</button> : undefined}>
        <form action={run}>
          <input type="hidden" name="record" value={record} />
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((r) => (
              <div key={r.id} className="min-w-0">
                <dt className={labelCls}>{r.heading}</dt>
                <dd className="break-words text-[13.5px] text-cx-text">{editing ? <input name={`d-${r.id}`} aria-label={r.heading} defaultValue={r.value} maxLength={4000} className={inputCls} /> : r.value}</dd>
              </div>
            ))}
          </dl>
          {editing && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="submit" disabled={pending} className={btnPrimary}>Save</button>
              <button type="button" disabled={pending} className={btnGhost} onClick={() => setEditing(false)}>Cancel</button>
              <span className="text-[12.5px] text-cx-muted">Empty one to remove it.</span>
            </div>
          )}
          {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}
        </form>
      </Section>
    </div>
  );
}
