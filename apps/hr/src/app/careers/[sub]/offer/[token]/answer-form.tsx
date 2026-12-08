"use client";
import { useState } from "react";
import { answerOffer } from "./actions";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";

export function AnswerForm({ sub, token, candidate }: { sub: string; token: string; candidate: string }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"accepted" | "declined" | null>(null);

  async function send(decision: "accepted" | "declined") {
    setBusy(true); setError(null);
    try {
      const r = await answerOffer(sub, token, decision, name);
      if (r.ok) setDone(decision);
      else setError(r.error ?? "Your answer could not be saved.");
    } catch {
      setError("Your answer could not be sent. Please check your connection and try again.");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  if (done) {
    return (
      <div role="status" className="rounded-[10px] border border-cx-line bg-cx-card p-6">
        <p className="text-[16px] font-semibold text-cx-text">{done === "accepted" ? "Thank you. You have accepted the offer." : "Thank you. You have declined the offer."}</p>
        <p className="mt-1 text-[13.5px] text-cx-muted">{done === "accepted" ? "The organisation will be in touch about joining." : "The organisation has been told. You can close this page."}</p>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
      <div>
        <label htmlFor="of-name" className={labelCls}>Type your full name as it is written on the letter ({candidate})</label>
        <input required id="of-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} autoComplete="off" className={inputCls} />
        <p className="mt-1 text-[12.5px] text-cx-muted">Typing your name is your signature. You can answer only once.</p>
      </div>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      {confirm ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-[13.5px] text-cx-text">{confirm === "accepted" ? "Accept this offer?" : "Decline this offer?"} This cannot be changed.</p>
          <button type="button" disabled={busy} onClick={() => send(confirm)} className={btnPrimary}>{busy ? "Saving" : "Yes, confirm"}</button>
          <button type="button" disabled={busy} onClick={() => setConfirm(null)} className={btnGhost}>Go back</button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={!name.trim()} onClick={() => setConfirm("accepted")} className={btnPrimary}>Accept the offer</button>
          <button type="button" disabled={!name.trim()} onClick={() => setConfirm("declined")} className={btnGhost}>Decline</button>
        </div>
      )}
    </form>
  );
}
