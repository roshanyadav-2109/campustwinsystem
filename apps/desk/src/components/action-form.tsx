"use client";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

// `go`: a page to open once the action has succeeded.
export type ActionResult = { error?: string; ok?: string; go?: string } | null;
type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

const TOAST_EVENT = "eternity:toast";
const Pending = createContext<boolean | null>(null);

// A form that runs a server action. Errors show next to the form, and what was typed stays there to fix (the form is
// submitted by hand, so React does not clear it). On success the form is cleared, as before, and a toast shows from the
// page frame, because the form itself often disappears once the page refreshes (an approved request leaves the queue,
// a check-in button becomes check-out). `onOk` runs after a success (for example to untick rows).
export function ActionForm({ action, children, className, id, onOk }: { action: Action; children: React.ReactNode; className?: string; reset?: boolean; id?: string; onOk?: () => void }) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(async (prev: ActionResult, form: FormData) => {
    const result = await action(prev, form);
    if (result?.ok) {
      window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: result.ok }));
      if (!result.error) ref.current?.reset();
      onOk?.();
    }
    if (result?.go && result.go.startsWith("/") && !result.go.startsWith("//")) window.location.assign(result.go);
    return result;
  }, null);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    let fd: FormData;
    try { fd = new FormData(form, by); } catch { fd = new FormData(form); if (by?.name) fd.append(by.name, by.value); }
    startTransition(() => run(fd));
  };
  return (
    <Pending.Provider value={pending}>
      <form ref={ref} id={id} onSubmit={submit} className={className}>
        {children}
        {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}
      </form>
    </Pending.Provider>
  );
}

export function Submit({ children, className, pending: pendingLabel }: { children: React.ReactNode; className: string; pending?: string }) {
  const mine = useContext(Pending);
  const { pending: native } = useFormStatus();
  const pending = mine ?? native;
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? (pendingLabel ?? "Saving") : children}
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
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
      {msg && (
        <p key={msg.n} role="status" className="rounded-md bg-cx-text px-4 py-2 text-[13.5px] font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.18)]">
          {msg.text}
        </p>
      )}
    </div>
  );
}
