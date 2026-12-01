"use client";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { btnGhost } from "@/components/ui";

// A form whose success answer carries a secret that is shown ONCE (an API key or a webhook signing secret).
export type RevealResult = { error?: string; ok?: string; reveal?: { label: string; value: string } } | null;
type Action = (prev: RevealResult, form: FormData) => Promise<RevealResult>;

function Go({ className, children, pending }: { className: string; children: React.ReactNode; pending: string }) {
  const { pending: p } = useFormStatus();
  return <button type="submit" disabled={p} className={`${className}${p ? " opacity-70" : ""}`}>{p ? pending + "…" : children}</button>;
}

export function RevealForm({ action, children, className, button, buttonClass, pending }: { action: Action; children?: React.ReactNode; className?: string; button: string; buttonClass: string; pending: string }) {
  const [state, run] = useActionState(action, null);
  const [copied, setCopied] = useState(false);
  return (
    <form action={run} className={className}>
      {children}
      <Go className={buttonClass} pending={pending}>{button}</Go>
      {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}
      {state?.reveal && (
        <div className="mt-3 rounded-md border border-cx-line-strong bg-cx-raised p-3">
          <p className="text-[12.5px] font-medium text-cx-text">{state.reveal.label}</p>
          <p className="mt-1 break-all font-mono text-[12.5px] text-cx-text" data-testid="revealed">{state.reveal.value}</p>
          <p className="mt-1 text-[12px] text-cx-muted">Copy it now. It is shown only once and cannot be looked up again.</p>
          <button type="button" className={`${btnGhost} mt-2`} onClick={() => { void navigator.clipboard?.writeText(state.reveal!.value).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy"}</button>
        </div>
      )}
    </form>
  );
}
