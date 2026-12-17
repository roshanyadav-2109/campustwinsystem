"use client";
import { useFormStatus } from "react-dom";

// A submit button that asks first. Used for steps that cannot be undone (publishing a merit list).
export function ConfirmSubmit({ children, className, message, pending: pendingLabel }: { children: React.ReactNode; className: string; message: string; pending?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {pending ? (pendingLabel ?? "Please wait") : children}
    </button>
  );
}
