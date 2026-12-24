"use client";
import { useEffect, useId, useState } from "react";

// A simple human figure (waving goodbye) — the logout "artifact".
function LogoutHuman() {
  return (
    <svg viewBox="0 0 128 128" className="h-28 w-28 lg:hidden" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="58" cy="118" rx="32" ry="5" className="fill-ink-900/10" stroke="none" />
      <circle cx="56" cy="30" r="14" className="text-ink-900" />
      <path d="M56 44 v34" className="text-ink-900" />
      <path d="M56 54 l-16 16" className="text-ink-900" />
      <path d="M56 54 l20 -16" className="text-ink-900" />
      <path d="M56 78 l-12 28" className="text-ink-900" />
      <path d="M56 78 l12 28" className="text-ink-900" />
      <path d="M84 28 q7 5 0 12" className="text-[#2a5ee0]" strokeWidth={3.5} />
      <path d="M92 21 q12 9 0 22" className="text-[#2a5ee0]" strokeWidth={3.5} />
    </svg>
  );
}

// The question before signing out. Phones: a tall sheet with a figure. Computers: a small question (.sh-ask, src/ui/shell.css).
export function SignOutModal({
  open,
  onClose,
  promptLabel,
  confirmLabel,
  cancelLabel,
}: {
  open: boolean;
  onClose: () => void;
  promptLabel: string;
  confirmLabel: string;
  cancelLabel: string;
}) {
  const [leaving, setLeaving] = useState(false);
  const title = useId();
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={title} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="sh-ask-back absolute inset-0 bg-ink-900/40 max-lg:backdrop-blur-md" onClick={onClose} />
      <div className="sh-ask relative z-10 flex max-h-[85vh] w-[92vw] flex-col items-center justify-center overflow-y-auto rounded-sm bg-surface p-6 text-center shadow-[var(--shadow-pop)] sm:h-[70vh] sm:w-[70vw] sm:p-8 lg:h-auto lg:items-stretch">
        <LogoutHuman />
        <p id={title} className="mt-6 t-h3 text-ink-900 lg:mt-0">{promptLabel}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-x-5 lg:mt-2 lg:justify-start gap-y-1 text-[13px]">
          <a href="/devices" className="text-ink-700 underline hover:text-ink-900">My devices</a>
          <a href="/fingerprint" className="text-ink-700 underline hover:text-ink-900">Set up fingerprint sign-in</a>
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-3 lg:justify-start">
          <button
            type="button"
            disabled={leaving}
            onClick={() => { setLeaving(true); window.location.assign("/auth/signout"); /* eslint-disable-line @next/next/no-location-assign-relative-destination -- a full load so the cleared session cookies apply everywhere */ }}
            className="sh-go inline-flex items-center gap-2 rounded-sm bg-[#c8102e] px-5 py-2.5 text-[13px] font-normal text-white transition-colors hover:bg-[#a50d26] disabled:opacity-80"
          >
            {leaving && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
            {leaving ? "Signing out…" : confirmLabel}
          </button>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="rounded-sm border border-hair bg-surface px-5 py-2.5 text-[13px] font-normal text-ink-900 transition-colors hover:bg-panel"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Vertical three-dot button beside the student's name. Opens the logout modal.
export function ProfileMenu({
  promptLabel,
  confirmLabel,
  cancelLabel,
}: {
  promptLabel: string;
  confirmLabel: string;
  cancelLabel: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Menu"
        className="flex shrink-0 flex-col items-center gap-[3px] rounded-md p-2 text-ink-900 hover:bg-surface"
      >
        <span className="h-[3px] w-[3px] rounded-full bg-current" />
        <span className="h-[3px] w-[3px] rounded-full bg-current" />
        <span className="h-[3px] w-[3px] rounded-full bg-current" />
      </button>
      <SignOutModal open={open} onClose={() => setOpen(false)} promptLabel={promptLabel} confirmLabel={confirmLabel} cancelLabel={cancelLabel} />
    </>
  );
}
