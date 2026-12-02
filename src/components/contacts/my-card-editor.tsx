"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { saveMyContactCard } from "@/app/dashboard/contacts/actions";
import type { Card } from "@/lib/data/contacts";

// "My contact card": what this person chooses to show. Nothing is filled in from their staff or HR record.
// At colleges and universities the same card feeds the faculty directory students open, so it also holds the optional About details.
export function MyCardEditor({ card, higherEd }: { card: Card; higherEd: boolean }) {
  const [f, setF] = useState({
    email: card.work_email ?? "", phone: card.work_phone ?? "", room: card.office_room ?? "", hours: card.hours ?? "",
    showPhone: card.show_phone, listed: card.in_directory,
    qualifications: card.qualifications ?? "", specialisation: card.specialisation ?? "", bio: card.bio ?? "",
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const set = (k: "email" | "phone" | "room" | "hours" | "qualifications" | "specialisation" | "bio") => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-700">
        {higherEd ? "Shown to people at your institution, and to students in the faculty directory. " : "Shown to everyone at your institution next to your role. "}
        Add only work details; leave a field empty to hide it. Your personal phone, home address and HR details are never shown.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Work email" htmlFor="card-email"><Input id="card-email" type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Work phone" htmlFor="card-phone"><Input id="card-phone" inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
        <Field label={higherEd ? "Cabin or office" : "Office or room"} htmlFor="card-room"><Input id="card-room" placeholder={higherEd ? "For example: Block B, cabin 4" : "For example: Admin block, room 4"} value={f.room} onChange={set("room")} /></Field>
        <Field label={higherEd ? "Office hours" : "Available hours"} htmlFor="card-hours"><Input id="card-hours" placeholder="For example: Mon to Sat, 9:00 to 2:00" value={f.hours} onChange={set("hours")} /></Field>
      </div>
      {higherEd && (
        <>
          <label className="flex items-center gap-2 text-[13px] text-ink-900">
            <input type="checkbox" checked={f.showPhone} disabled={!f.phone.trim()} onChange={(e) => setF({ ...f, showPhone: e.target.checked })} />
            Show my work phone to students (off by default)
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Qualifications (optional)" htmlFor="card-qual"><Input id="card-qual" maxLength={200} placeholder="For example: PhD, M.Tech" value={f.qualifications} onChange={set("qualifications")} /></Field>
            <Field label="Specialisation or research areas (optional)" htmlFor="card-spec"><Input id="card-spec" maxLength={300} placeholder="For example: Databases, machine learning" value={f.specialisation} onChange={set("specialisation")} /></Field>
          </div>
          <Field label="Short bio (optional)" htmlFor="card-bio"><Textarea id="card-bio" rows={3} maxLength={600} value={f.bio} onChange={set("bio")} /></Field>
          <p className="text-[12px] text-ink-500">The courses you teach this semester are added automatically from the teaching allocation.</p>
          <label className="flex items-center gap-2 text-[13px] text-ink-900">
            <input type="checkbox" checked={f.listed} onChange={(e) => setF({ ...f, listed: e.target.checked })} />
            List me in the faculty directory
          </label>
        </>
      )}
      <div className="flex items-center gap-3">
        <Button disabled={pending} onClick={() => start(async () => {
          const r = await saveMyContactCard(f);
          setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
          if (r.ok) router.refresh();
        })}>Save my card</Button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] font-medium ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
