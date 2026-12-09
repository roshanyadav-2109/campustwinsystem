"use client";
import { markUnlabelled } from "./mark-required";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

// `go`: a page to open once the action has succeeded.
export type ActionResult = { error?: string; ok?: string; go?: string } | null;
type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

const TOAST_EVENT = "eternity:toast";

// A form that runs a server action. Errors show next to the form (it is still
// there to fix). Success shows as a toast from the page frame, because the form
// itself often disappears once the page refreshes (an approved request leaves
// the queue, a check-in button becomes check-out).
export function ActionForm({ action, children, className, reset, id }: { action: Action; children: React.ReactNode; className?: string; reset?: boolean; id?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  const sent = useRef<FormData | null>(null);
  const [state, run] = useActionState(async (prev: ActionResult, form: FormData) => {
    sent.current = form;
    const result = await action(prev, form);
    if (result?.ok) {
      window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: result.ok }));
      if (reset) ref.current?.reset();
    }
    if (result?.go && result.go.startsWith("/") && !result.go.startsWith("//")) window.location.assign(result.go);
    return result;
  }, null);
  // React clears a form after its action runs. On an error, put back what was typed so it can be fixed, not retyped.
  useEffect(() => {
    if (state?.error && sent.current && ref.current) restore(ref.current, sent.current);
  }, [state]);
  useEffect(() => { if (ref.current) markUnlabelled(ref.current); }, []);
  return (
    <form ref={ref} id={id} action={run} className={className}>
      {children}
      {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}
    </form>
  );
}

function restore(form: HTMLFormElement, data: FormData) {
  const seen = new Map<string, number>();
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) || !el.name) continue;
    if (el instanceof HTMLInputElement && ["hidden", "file", "password", "submit", "button", "reset", "image"].includes(el.type)) continue;
    const values = data.getAll(el.name).map(String);
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) el.checked = values.includes(el.value);
    else if (el instanceof HTMLSelectElement && el.multiple) for (const o of Array.from(el.options)) o.selected = values.includes(o.value);
    else {
      const i = seen.get(el.name) ?? 0;
      seen.set(el.name, i + 1);
      if (i < values.length) el.value = values[i];
    }
  }
}

export function Submit({ children, className, pending: pendingLabel }: { children: React.ReactNode; className: string; pending?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-busy={pending} className={`${className}${pending ? " cursor-wait opacity-70" : ""}`}>
      {pending ? (
        <span className="inline-flex items-center gap-2">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 animate-spin" fill="none" stroke="currentColor" strokeWidth="3"><circle cx="12" cy="12" r="9" opacity="0.25" /><path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" /></svg>
          {pendingLabel ?? "Saving"}…
        </span>
      ) : children}
    </button>
  );
}

// Lives in the page frame, so it outlasts the form that triggered it.
export function Toaster() {
  const [msg, setMsg] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      setMsg((m) => ({ text, n: (m?.n ?? 0) + 1 }));
      clearTimeout(timer);
      timer = setTimeout(() => setMsg(null), 3500);
    };
    window.addEventListener(TOAST_EVENT, on);
    return () => { window.removeEventListener(TOAST_EVENT, on); clearTimeout(timer); };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] lg:bottom-5 flex justify-center px-4">
      {msg && (
        <p key={msg.n} role="status" className="rounded-md bg-cx-text px-4 py-2 text-[13.5px] font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.18)]">
          {msg.text}
        </p>
      )}
    </div>
  );
}
