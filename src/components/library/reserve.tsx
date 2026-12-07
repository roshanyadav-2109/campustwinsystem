"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Note } from "@/ui/parts";
import { reserveBook } from "@/app/dashboard/library/opac-actions";
import { cancelHold } from "@/app/dashboard/library/hold-actions";

// Reserve a title that is out (a student for self, a parent for the child), or give the reservation up.
export function ReserveButton({ bookId, studentId }: { bookId: number; studentId: number | null }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="flex flex-col items-start gap-2">
      <Btn kind="primary" disabled={pending} onClick={() => start(async () => {
        const r = await reserveBook(bookId, studentId);
        setMsg(r.ok ? { ok: true, text: r.message ?? "Reserved." } : { ok: false, text: r.error });
        if (r.ok) router.refresh();
      })}>{pending ? "Reserving" : "Reserve this book"}</Btn>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}

export function CancelReservation({ holdId }: { holdId: number }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="flex flex-col items-start gap-2">
      <Btn size={28} kind="quiet" disabled={pending} onClick={() => start(async () => {
        const r = await cancelHold(holdId);
        if (r.ok) router.refresh(); else setMsg(r.error);
      })}>{pending ? "Cancelling" : "Cancel the reservation"}</Btn>
      {msg && <Note ok={false}>{msg}</Note>}
    </div>
  );
}
