"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { saveMyContactCard } from "@/app/dashboard/contacts/actions";

// "My contact card": what this person chooses to show on the chart. Nothing is filled in from their staff record.
export function MyCardEditor({ card }: { card: { work_email: string | null; work_phone: string | null; office_room: string | null; hours: string | null } }) {
  const [f, setF] = useState({ email: card.work_email ?? "", phone: card.work_phone ?? "", room: card.office_room ?? "", hours: card.hours ?? "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-700">Shown to everyone at your institution next to your role. Add only work details; leave a field empty to hide it.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Work email" htmlFor="card-email"><Input id="card-email" type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Work phone" htmlFor="card-phone"><Input id="card-phone" inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Office or room" htmlFor="card-room"><Input id="card-room" placeholder="For example: Admin block, room 4" value={f.room} onChange={set("room")} /></Field>
        <Field label="Available hours" htmlFor="card-hours"><Input id="card-hours" placeholder="For example: Mon to Sat, 9:00 to 2:00" value={f.hours} onChange={set("hours")} /></Field>
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={pending} onClick={() => start(async () => {
          const r = await saveMyContactCard(f);
          setMsg(r.ok ? { ok: true, text: "Saved. Your card shows on the chart." } : { ok: false, text: r.error });
          if (r.ok) router.refresh();
        })}>Save my card</Button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
