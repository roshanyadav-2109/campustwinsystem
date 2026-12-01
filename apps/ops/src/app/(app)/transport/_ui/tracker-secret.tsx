"use client";
import { useActionState } from "react";
import { Submit } from "@/components/action-form";
import type { TrackerResult } from "../actions";

type Action = (prev: TrackerResult, form: FormData) => Promise<TrackerResult>;

// Add a tracker or make a new secret: the secret is shown here once (the database keeps only its hash).
export function SecretForm({ action, children, button, className, url }: { action: Action; children?: React.ReactNode; button: string; className: string; url: string }) {
  const [state, run] = useActionState(action, null);
  return (
    <form action={run} className="space-y-2">
      <div className="grid items-end gap-2 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">{children}<div><Submit className={className}>{button}</Submit></div></div>
      {state?.error && <p role="alert" className="text-[13px] text-cx-bad">{state.error}</p>}
      {state?.token && (
        <div className="rounded-md border border-cx-line-strong bg-cx-raised p-3 text-[13px] text-cx-text-2">
          <p className="font-medium text-cx-text">{state.ok} Copy the secret now: it is not shown again.</p>
          <p className="mt-1 break-all font-mono text-[12.5px] text-cx-text select-all">{state.token}</p>
          <p className="mt-2">Tracker address: <span className="font-mono select-all">{url}</span> with the header <span className="font-mono">Authorization: Bearer &lt;secret&gt;</span>,
            or for OsmAnd / Traccar Client: <span className="break-all font-mono select-all">{url}?id={state.token}</span></p>
        </div>
      )}
    </form>
  );
}
