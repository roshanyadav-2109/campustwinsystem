"use client";
import { useState, useTransition } from "react";
import { showPhone } from "@/lib/phone";
import { Phone } from "@/ui/phone";
import { downloadPdf, type PdfDoc } from "@/lib/pdf";
import { usePanelOpen } from "@/components/student/record-list";
import { Btn, Note } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import { emergencyCard, type EmergencyCard } from "@/app/dashboard/health-room/actions";

// One tap: blood group, allergies, conditions with what to do, and who to call.
// Printable as a PDF so it can go on trips and sports days.
export function emergencyPdf(c: EmergencyCard): PdfDoc {
  return {
    filename: `emergency-card-${(c.admission_no || c.name).replace(/[^A-Za-z0-9]+/g, "-")}.pdf`,
    title: "Emergency medical card",
    meta: [c.name, [c.class, c.admission_no].filter(Boolean).join(" ")].filter(Boolean),
    blocks: [
      { kind: "facts", items: [["Blood group", c.blood_group || "Not recorded"], ["Allergies", c.allergies || "None recorded"],
        ["Fit for sports", c.fitness ? (c.fitness.fit ? `Yes${c.fitness.valid_until ? ` (until ${c.fitness.valid_until})` : ""}` : "No") : "Not recorded"]] },
      { kind: "table", heading: "Conditions and what to do", headers: ["Condition", "In an emergency"],
        rows: c.conditions.length ? c.conditions.map((x) => [x.name, x.instruction || "Call the school nurse"]) : [["None recorded", ""]] },
      { kind: "table", heading: "Who to call", headers: ["Name", "Relation", "Phone"],
        rows: [...(c.emergency_name || c.emergency_phone ? [[c.emergency_name || "Emergency contact", "Emergency contact", showPhone(c.emergency_phone)]] : []),
               ...c.guardians.map((g) => [g.name, g.relation || "Guardian", showPhone(g.phone)])] },
    ],
  };
}

export function EmergencyCardButton({ studentId, label = "Emergency card", size = "sm", button }: { studentId: number; label?: string; size?: "sm" | "md"; /** a real button, for a page or section head */ button?: boolean }) {
  const [card, show] = usePanelOpen<EmergencyCard>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = () => start(async () => {
    setErr(null);
    const r = await emergencyCard(studentId);
    if (r.ok) show(r.card); else setErr(r.error);
  });
  return (
    <>
      {/* red text, not a button (owner, 26 Dec 2026) */}
      {button ? <Btn disabled={pending} aria-expanded={!!card} onClick={open}>{pending ? "Opening" : label}</Btn>
        : <button type="button" className="ct-redlink" data-size={size} disabled={pending} aria-expanded={!!card} onClick={open}>{pending ? "Opening" : label}</button>}
      {err && <Note ok={false}>{err}</Note>}
      <SidePanel open={!!card} onClose={() => show(null)} title="Emergency card" foot={card && <Btn kind="primary" icon="download-simple" onClick={() => downloadPdf(emergencyPdf(card))}>Download</Btn>}>
        {card && <CardFacts c={card} />}
      </SidePanel>
    </>
  );
}

/** What someone needs in the first minute: blood group and allergies large, then what to do, then who to call (a phone calls at once). */
function CardFacts({ c }: { c: EmergencyCard }) {
  const people = [...(c.emergency_name || c.emergency_phone ? [{ name: c.emergency_name || "Emergency contact", relation: "Emergency contact", phone: c.emergency_phone }] : []), ...c.guardians];
  return (
    <div className="space-y-6">
      <p><b className="block text-[18px] font-semibold">{c.name}</b>{[c.class, c.admission_no].filter(Boolean).join(", ")}</p>
      <div className="grid grid-cols-2 gap-2">
        <p>Blood group<b className="block text-[26px] font-semibold leading-9">{c.blood_group || "Not recorded"}</b></p>
        <p>Allergies<b className="block text-[16px] font-semibold leading-6">{c.allergies || "None recorded"}</b></p>
      </div>
      <section><h3 className="mb-3 text-[15.5px] font-semibold">What to do</h3>
        {c.conditions.length ? <ul className="space-y-2">{c.conditions.map((x, i) => <li key={i} className="rounded-[8px] bg-panel px-4 py-3"><b className="block font-semibold">{x.name}</b>{x.instruction || "Call the school nurse"}</li>)}</ul> : <p>No conditions recorded.</p>}</section>
      <section><h3 className="mb-3 text-[15.5px] font-semibold">Who to call</h3>
        {people.length ? <ul className="space-y-2">{people.map((g, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] bg-panel px-4 py-3"><span><b className="block font-semibold">{g.name}</b>{g.relation || "Guardian"}</span>
            {g.phone ? <span className="text-[16px] font-semibold"><Phone value={g.phone} /></span> : "No phone"}</li>))}</ul> : <p>Nobody recorded.</p>}</section>
    </div>
  );
}
