"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { day } from "@/components/graduation/bits";
import { chooseAttendance } from "@/app/dashboard/graduation/actions";

// The student's choice: attend the convocation in person, or receive the degree in absentia.
export function AttendanceChoice({ entryId, current, closed, until }: { entryId: number; current: string; closed: boolean; until: string | null }) {
  const [choice, setChoice] = useState(current);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const pick = (c: "in_person" | "in_absentia") => start(async () => {
    const r = await chooseAttendance(entryId, c);
    if (r.ok) setChoice(c);
    setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
  });
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <p className="font-medium text-ink-900">Will you attend?{until && <span className="font-normal text-ink-500"> Choose by {day(until)}.</span>}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={choice === "in_person" ? "primary" : "subtle"} disabled={pending || closed} onClick={() => pick("in_person")}>Attend in person</Button>
        <Button size="sm" variant={choice === "in_absentia" ? "primary" : "subtle"} disabled={pending || closed} onClick={() => pick("in_absentia")}>Receive in absentia</Button>
      </div>
      {closed && <p className="text-[12px] text-muted">Choices are closed. Ask the Registrar to change yours.</p>}
      {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
    </div>
  );
}
