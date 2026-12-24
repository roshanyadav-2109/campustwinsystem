"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, pending, run };
}

// One button with a reason box: used on the lectures page for relaxation and unlock.
export function AskButton({ label, ariaLabel, send }: { label: string; ariaLabel: string; send: (reason: string) => Promise<{ ok: boolean; message?: string; error?: string }> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { msg, pending, run } = useAct();
  if (msg?.ok) return <Msg m={msg} />;
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>{label}</Button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Input className="h-7 w-52 text-[12px]" aria-label={ariaLabel} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button size="sm" disabled={pending} onClick={() => run(() => send(reason))}>Send</Button>
      <Msg m={msg} />
    </span>
  );
}
