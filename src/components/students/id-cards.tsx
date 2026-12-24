"use client";
import { useId, useState, useTransition } from "react";
import { Btn, Fld, Note, Select } from "@/ui/parts";
import { prepareIdCards } from "@/app/dashboard/students/manage/id-card-actions";
import { downloadIdCards, unprintableNames } from "@/lib/id-card-pdf";

// Print a whole section's ID cards at once (Student records).
export function IdCardsForSection({ sections }: { sections: { id: number; label: string }[] }) {
  const uid = useId();
  const [sectionId, setSectionId] = useState<number | "">(sections[0]?.id ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const label = sections.find((s) => s.id === sectionId)?.label ?? "";
  const print = () => start(async () => {
      setMsg(null);
      const r = await prepareIdCards({ sectionId: Number(sectionId) });
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      await downloadIdCards(r.sheet, `ID cards ${label} ${r.sheet.yearName}`);
      const odd = unprintableNames(r.sheet);
      const noPhoto = r.sheet.cards.filter((c) => !c.photoUrl).length;
      setMsg({ ok: true, text: `${r.sheet.cards.length} cards ready.${noPhoto ? ` ${noPhoto} without a photo (initials shown).` : ""}${odd.length ? ` Names with letters the card cannot print: ${odd.slice(0, 5).join(", ")}.` : ""}` });
  });
  return (
    <div className="space-y-6">
      <p>Eight cards to an A4 sheet: photo, class, blood group, a phone to call and a QR code to check the card.</p>
      <Fld label="Section" htmlFor={`${uid}-s`}><Select required id={`${uid}-s`} value={sectionId} onChange={(e) => { setMsg(null); setSectionId(Number(e.target.value) || ""); }}>
        {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
      <Btn kind="primary" icon="print" disabled={pending || !sectionId} onClick={print}>{pending ? "Making the cards" : "Print the cards"}</Btn>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
