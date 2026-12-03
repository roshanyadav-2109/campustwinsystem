"use client";
import { useState, useTransition } from "react";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { PickField, TextField } from "@/components/admissions/fields";
import { AdmCard, SaveLine, type Msg } from "@/components/admissions/ct-parts";
import { setAdmissionRules, setAdmissionYear } from "@/app/dashboard/admissions/selection/actions";

// The admission year, the application fee, how long an offer stays open, and the waiting list rule.
export function AdmissionRules({ years, yearId, fee, offerDays, auto, canEdit }: { years: { id: number; name: string; current: boolean }[]; yearId: number; fee: number | null; offerDays: number; auto: boolean; canEdit: boolean }) {
  const [y, setY] = useState(String(yearId));
  const [f, setF] = useState(fee == null ? "" : String(Number(fee)));
  const [d, setD] = useState(String(offerDays));
  const [a, setA] = useState(auto);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <AdmCard icon="settings" title="Fee, offers and waiting list">
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="w-48">
          <PickField label="Admissions are for" value={y} disabled={!canEdit || pending}
            options={years.map((yr) => ({ value: String(yr.id), label: `${yr.name}${yr.current ? " (this year)" : ""}` }))}
            onChange={(v) => { setY(v); start(async () => { const r = await setAdmissionYear(Number(v)); setMsg(r.ok ? { ok: true, text: "Admission year saved." } : { ok: false, text: r.error }); }); }} />
        </div>
        <div className="w-36"><TextField label="Application fee (₹)" inputMode="decimal" disabled={!canEdit} value={f} onChange={setF} optional /></div>
        <div className="w-36"><TextField label="Offer open (days)" inputMode="numeric" disabled={!canEdit} value={d} onChange={setD} /></div>
        <div className="pb-2"><CheckboxInput label="Offer free seats to the waiting list on their own" isDisabled={!canEdit} value={a} onChange={setA} /></div>
        {canEdit && <button type="button" className="ct-btn" disabled={pending} onClick={() => start(async () => { const r = await setAdmissionRules(f, d, a); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); })}>Save</button>}
        <SaveLine m={msg} className="pb-2" />
      </div>
      <p className="ct-meta mt-3">Families pay from their application link when online payment is on (Settings, Online payment).</p>
    </AdmCard>
  );
}
