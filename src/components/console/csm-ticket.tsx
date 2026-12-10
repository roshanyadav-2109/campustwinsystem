"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerTicket, moveTicket } from "@/app/console/csm-actions";
import { btnPrimary, inputCls, labelCls } from "@/components/console/ui";

const OPTIONS: [string, string][] = [["", "Keep as it is"], ["in_progress", "In progress"], ["waiting", "Waiting on them"], ["resolved", "Resolved"], ["open", "Open"]];

// Answer a ticket from an institution, and move it along.
export function CsmTicketReply({ id }: { id: number }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="csm-reply" className={labelCls}>Reply</label>
        <textarea id="csm-reply" required rows={4} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} h-auto py-2`} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="csm-status" className={labelCls}>Then mark it</label>
          <select id="csm-status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
            {OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <button type="button" className={btnPrimary} disabled={pending || !text.trim()}
          onClick={() => start(async () => { const r = await answerTicket(id, text, status || null); if (r.ok) { setText(""); setErr(null); router.refresh(); } else setErr(r.error ?? "Could not send."); })}>
          {pending ? "Sending" : "Send reply"}
        </button>
        {err && <p role="alert" className="text-[13px] text-red-700">{err}</p>}
      </div>
    </div>
  );
}

export function CsmTicketStatus({ id, status }: { id: number; status: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <select aria-label="Status" value={status} disabled={pending} className={inputCls}
        onChange={(e) => { const v = e.target.value; start(async () => { const r = await moveTicket(id, v); if (r.ok) router.refresh(); else setErr(r.error ?? "Could not change it."); }); }}>
        {OPTIONS.filter(([v]) => v).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {err && <span role="alert" className="text-[12px] text-red-700">{err}</span>}
    </span>
  );
}
