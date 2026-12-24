"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "@/ui/kit";

// The question before signing out: the same one as everywhere. The menu that opens it lies outside the page, so the question is
// put into the page, where its look applies.
export function SignOutModal({ open, onClose, promptLabel, confirmLabel, cancelLabel }: { open: boolean; onClose: () => void; promptLabel: string; confirmLabel: string; cancelLabel: string }) {
  const [leaving, setLeaving] = useState(false);
  if (!open) return null;
  return createPortal(
    <ConfirmDialog open onClose={onClose} title={promptLabel} confirm={leaving ? "Signing out" : confirmLabel} keep={cancelLabel} busy={leaving}
      onConfirm={() => { setLeaving(true); window.location.assign("/auth/signout"); /* eslint-disable-line @next/next/no-location-assign-relative-destination -- a full load so the cleared session cookies apply everywhere */ }}>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
        <a href="/devices" className="underline underline-offset-[3px]">My devices</a>
        <a href="/fingerprint" className="underline underline-offset-[3px]">Set up fingerprint sign-in</a>
      </p>
    </ConfirmDialog>, document.getElementById("main") ?? document.body);
}
