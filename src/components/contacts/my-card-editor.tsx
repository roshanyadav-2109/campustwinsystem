"use client";
import { useState, useTransition } from "react";
import { PhoneInput } from "@/ui/phone-input";
import { useRouter } from "next/navigation";
import { Btn, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";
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
    <form className="flex flex-col gap-5" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveMyContactCard(f);
        setMsg(r.ok ? { ok: true, text: "Card saved" } : { ok: false, text: r.error });
        if (r.ok) router.refresh();
      });
    }}>
      <p>{higherEd ? "Your institution sees this, and students in the faculty directory. " : "Everyone at your institution sees this. "}Leave a field empty to hide it.</p>
      <Fld label="Work email" htmlFor="card-email"><Input id="card-email" type="email" value={f.email} onChange={set("email")} /></Fld>
      <Fld label="Work phone" htmlFor="card-phone"><PhoneInput id="card-phone" value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Fld>
      {higherEd && <Checkbox label="Show my work phone to students" checked={f.showPhone} disabled={!f.phone.trim()} onChange={(e) => setF({ ...f, showPhone: e.target.checked })} />}
      <Fld label={higherEd ? "Cabin or office" : "Office or room"} htmlFor="card-room"><Input id="card-room" placeholder={higherEd ? "Block B, cabin 4" : "Admin block, room 4"} value={f.room} onChange={set("room")} /></Fld>
      <Fld label={higherEd ? "Office hours" : "Available hours"} htmlFor="card-hours"><Input id="card-hours" placeholder="Mon to Sat, 9:00 to 2:00" value={f.hours} onChange={set("hours")} /></Fld>
      {higherEd && (
        <>
          <Fld label="Qualifications" htmlFor="card-qual"><Input id="card-qual" maxLength={200} placeholder="PhD, M.Tech" value={f.qualifications} onChange={set("qualifications")} /></Fld>
          <Fld label="Specialisation or research areas" htmlFor="card-spec"><Input id="card-spec" maxLength={300} value={f.specialisation} onChange={set("specialisation")} /></Fld>
          <Fld label="About me" htmlFor="card-bio"><Textarea id="card-bio" rows={3} maxLength={600} value={f.bio} onChange={set("bio")} /></Fld>
          <Checkbox label="List me in the faculty directory" checked={f.listed} onChange={(e) => setF({ ...f, listed: e.target.checked })} />
        </>
      )}
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Saving…" : "Save my card"}</Btn>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}
