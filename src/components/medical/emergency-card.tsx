"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { downloadPdf, type PdfDoc } from "@/lib/pdf";
import { emergencyCard, type EmergencyCard } from "@/app/dashboard/health-room/actions";

// One tap: blood group, allergies, conditions with what to do, and who to call.
// Printable as a PDF so it can go on trips and sports days.
export function emergencyPdf(c: EmergencyCard): PdfDoc {
  return {
    filename: `emergency-card-${(c.admission_no || c.name).replace(/[^A-Za-z0-9]+/g, "-")}.pdf`,
    title: "Emergency medical card",
    meta: [c.name, [c.class, c.admission_no].filter(Boolean).join(" · ")].filter(Boolean),
    blocks: [
      { kind: "facts", items: [["Blood group", c.blood_group || "Not recorded"], ["Allergies", c.allergies || "None recorded"],
        ["Fit for sports", c.fitness ? (c.fitness.fit ? `Yes${c.fitness.valid_until ? ` (until ${c.fitness.valid_until})` : ""}` : "No") : "Not recorded"]] },
      { kind: "table", heading: "Conditions and what to do", headers: ["Condition", "In an emergency"],
        rows: c.conditions.length ? c.conditions.map((x) => [x.name, x.instruction || "Call the school nurse"]) : [["None recorded", ""]] },
      { kind: "table", heading: "Who to call", headers: ["Name", "Relation", "Phone"],
        rows: [...(c.emergency_name || c.emergency_phone ? [[c.emergency_name || "Emergency contact", "Emergency contact", c.emergency_phone || ""]] : []),
               ...c.guardians.map((g) => [g.name, g.relation || "Guardian", g.phone || ""])] },
    ],
  };
}

export function EmergencyCardButton({ studentId, label = "Emergency card", size = "sm" }: { studentId: number; label?: string; size?: "sm" | "md" }) {
  const [card, setCard] = useState<EmergencyCard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Button size={size} variant="subtle" disabled={pending} onClick={() => start(async () => {
        setErr(null);
        const r = await emergencyCard(studentId);
        if (r.ok) setCard(r.card); else setErr(r.error);
      })}>{pending ? "Opening…" : label}</Button>
      {err && <span className="ml-2 text-[12px] font-medium text-down" role="alert">{err}</span>}
      {card && (
        <div role="dialog" aria-modal="true" aria-label="Emergency medical card" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setCard(null)}>
          <div className="w-full max-w-md rounded-md bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <div className="text-[12px] font-semibold uppercase tracking-wide text-down">Emergency medical card</div>
                <div className="text-[18px] font-semibold text-ink-900">{card.name}</div>
                <div className="text-[13px] text-ink-500">{[card.class, card.admission_no].filter(Boolean).join(" · ")}</div>
              </div>
              <div className="rounded-sm border-2 border-down px-3 py-1 text-center">
                <div className="text-[11px] text-ink-500">Blood</div>
                <div className="text-[20px] font-bold text-down">{card.blood_group || "?"}</div>
              </div>
            </div>
            <dl className="space-y-2 text-[14px]">
              <div><dt className="text-[12px] font-semibold text-ink-500">Allergies</dt><dd className="text-ink-900">{card.allergies || "None recorded"}</dd></div>
              <div>
                <dt className="text-[12px] font-semibold text-ink-500">Conditions and what to do</dt>
                <dd>{card.conditions.length ? (
                  <ul className="space-y-1">{card.conditions.map((x, i) => <li key={i}><b>{x.name}</b>{x.instruction ? `: ${x.instruction}` : ""}</li>)}</ul>
                ) : "None recorded"}</dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold text-ink-500">Who to call</dt>
                <dd><ul className="space-y-0.5">
                  {(card.emergency_name || card.emergency_phone) && <li>{card.emergency_name || "Emergency contact"}: <span className="tabular">{card.emergency_phone}</span></li>}
                  {card.guardians.map((g, i) => <li key={i}>{g.name}{g.relation ? ` (${g.relation})` : ""}: <span className="tabular">{g.phone || "no phone"}</span></li>)}
                </ul></dd>
              </div>
            </dl>
            <div className="mt-4 flex gap-2">
              <Button size="sm" onClick={() => downloadPdf(emergencyPdf(card))}>Download PDF</Button>
              <Button size="sm" variant="subtle" onClick={() => setCard(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
