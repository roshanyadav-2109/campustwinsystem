"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { useT } from "@/i18n/provider";
import { leaveProofLink, decideLeave } from "@/app/dashboard/leave/actions";

// Approve in one tap; Decline asks for the reason right here in the row (no pop-up box), and errors show under it.
export function LeaveDecision({ id }: { id: number }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const decide = (status: "approved" | "rejected") => start(async () => {
    setErr(null);
    const r = await decideLeave(id, status, status === "rejected" ? note.trim() : undefined);
    if (!r.ok) setErr(r.error ?? "That did not work. Please try again.");
  });
  return (
    <div className="space-y-2">
      {declining ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input required autoFocus aria-label="Why is this leave declined?" placeholder="Why is it declined? (the family sees this)" className="h-10 min-w-0 flex-1 text-[14px]"
            maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && note.trim().length >= 2) decide("rejected"); }} />
          <Button size="md" variant="danger" disabled={pending || note.trim().length < 2} onClick={() => decide("rejected")}>{t("leave.reject")}</Button>
          <Button size="md" variant="ghost" disabled={pending} onClick={() => { setDeclining(false); setNote(""); }}>Back</Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button size="md" variant="subtle" disabled={pending} onClick={() => decide("approved")}>{pending ? t("common.saving") : t("leave.approve")}</Button>
          <Button size="md" variant="ghost" disabled={pending} onClick={() => setDeclining(true)}>{t("leave.reject")}</Button>
        </div>
      )}
      {err && <p role="alert" className="text-[13px] font-medium text-down">{err}</p>}
    </div>
  );
}

export function ProofLink({ leaveId }: { leaveId: number }) {
  const [err, setErr] = useState<string | null>(null);
  return (<>
    <button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => { const w = window.open("about:blank", "_blank"); void leaveProofLink(leaveId).then((r) => { if (r.ok && w) { w.opener = null; w.location.href = r.url; } else { w?.close(); setErr(r.ok ? "Allow pop-ups to open it." : r.error); } }); }}>Open proof</button>
    {err && <span className="ml-2 text-[12px] text-down">{err}</span>}</>);
}
