"use client";
import { useState, useTransition } from "react";
import { Note } from "@/ui/parts";
import { Choices } from "@/ui/kit";
import { day } from "@/components/graduation/bits";
import { chooseAttendance } from "@/app/dashboard/graduation/actions";

// The student's choice: attend the convocation in person, or receive the degree in absentia. Saved as soon as it is chosen.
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
    <div className="space-y-3">
      <h3 className="t-h3 text-ink-900">Will you attend?{until && !closed ? ` Choose by ${day(until)}` : ""}</h3>
      <Choices label="Will you attend?" options={[{ value: "in_person", label: "Attend in person" }, { value: "in_absentia", label: "Receive in absentia" }]} value={choice} disabled={pending || closed} onChange={(v) => pick(v[0] as "in_person" | "in_absentia")} />
      {closed && <p className="text-[14px] text-ink-900">Choices are closed. Ask the Registrar to change yours.</p>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
