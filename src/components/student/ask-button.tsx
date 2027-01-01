"use client";
// A button for a step that is asked about first (delete, remove, cancel, withdraw): the question, then the step, then the page's
// new figures. What went wrong shows in the question, so nothing is lost. kind="danger" with the trash icon for delete and remove.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, type BtnKind } from "@/ui/parts";
import { ConfirmDialog, type IconName } from "@/ui/kit";

export type AskOutcome = { ok: boolean; message?: string; error?: string } | void | null | undefined;

export function AskButton({ label, ask, confirm, keep = "Keep it", icon, kind = "secondary", size = 32, className, disabled, name, children, act, after }: {
  label: string; /** the question */ ask: string; /** the button that does it */ confirm?: string; keep?: string; icon?: IconName; kind?: BtnKind; size?: 28 | 32; className?: string; disabled?: boolean;
  /** for a screen reader, where the same button is on many rows */ name?: string; children?: React.ReactNode;
  act: () => Promise<AskOutcome>; after?: (r: AskOutcome) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () => start(async () => {
    setErr(null);
    const r = await act();
    if (r && !r.ok) { setErr(r.error ?? "Something went wrong. Please try again."); return; }
    setOpen(false); router.refresh(); after?.(r);
  });
  return (
    <>
      <Btn kind={kind} icon={icon} size={size} className={className} disabled={disabled || pending} aria-label={name} onClick={() => { setErr(null); setOpen(true); }}>{label}</Btn>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={run} title={ask} confirm={confirm ?? label} keep={keep} busy={pending} error={err}>{children}</ConfirmDialog>
    </>
  );
}
