"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { undoYearSwitch } from "@/app/dashboard/promotion/actions";

// CampusTwin Support: undo today's "Start the new year" (0802). The database allows it only the same day, only for support.
export function YearSwitchUndo({ switchId, label }: { switchId: number; label: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 rounded-sm border border-hair bg-surface p-4">
      <div className="text-[14px] font-semibold text-ink-900">Undo the year switch</div>
      <p className="text-[13px] text-ink-700">{label} Undo puts the old year back as the current one. Only today, and it is logged.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-9 w-72" aria-label="Why it is undone" placeholder="Why it is undone" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button size="sm" variant="danger" disabled={pending || reason.trim().length < 5}
          onClick={() => start(async () => {
            const r = await undoYearSwitch({ switchId, reason });
            setMsg(r.ok ? { ok: true, text: "Undone. The old year is current again." } : { ok: false, text: r.error });
            if (r.ok) router.refresh();
          })}>{pending ? "Undoing…" : "Undo"}</Button>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
    </div>
  );
}
