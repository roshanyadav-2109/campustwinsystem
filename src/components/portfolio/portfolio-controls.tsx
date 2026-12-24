"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Fld, Input, Note } from "@/ui/parts";
import { verifyItem } from "@/app/dashboard/portfolio/actions";
import { AskButton } from "@/components/student/ask-button";

// Staff: verify (or un-verify) an item they can see.
export function VerifyControl({ itemId, verified }: { itemId: number; verified: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const verify = () => start(async () => { const r = await verifyItem(itemId, true, note); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) { setOpen(false); router.refresh(); } });
  return (
    <div className="space-y-4">
      {verified ? <AskButton kind="danger" icon="trash" label="Remove verification" ask="Remove the verification?" confirm="Remove" disabled={pending} act={() => verifyItem(itemId, false, note)} after={(r) => setMsg({ ok: true, text: r?.message ?? "Saved." })} />
        : open ? (
          <>
            <Fld label="What you checked" htmlFor={`v-${itemId}`} hint="Optional"><Input id={`v-${itemId}`} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
            <div className="flex gap-2"><Btn kind="primary" disabled={pending} onClick={verify}>Verify</Btn><Btn kind="quiet" onClick={() => setOpen(false)}>Back</Btn></div>
          </>
        ) : <Btn kind="primary" onClick={() => setOpen(true)}>Verify</Btn>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}

export function PrintButton() {
  return <Btn icon="printer" className="print:hidden" onClick={() => window.print()}>Print or save as PDF</Btn>;
}
