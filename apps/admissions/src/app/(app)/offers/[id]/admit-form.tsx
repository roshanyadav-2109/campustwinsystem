"use client";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/components/action-form";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Buttons({ dup }: { dup: boolean }) {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={pending} className={dup ? btnGhost : btnPrimary}>{pending ? "Admitting" : "Admit into CampusTwin"}</button>
      {dup && <button type="submit" name="allow_duplicate" value="1" disabled={pending} className={btnPrimary}>It is a different person: admit anyway</button>}
    </div>
  );
}

// Admit panel. Keeps what was typed, so a "same child already on the rolls" warning can be answered without typing again.
export function AdmitForm({ action, offer, application, sections, recent }: { action: Action; offer: number; application: number; sections: { id: number; name: string }[]; recent: string[] }) {
  const router = useRouter();
  const [state, run] = useActionState(action, null);
  const [section, setSection] = useState(sections.length === 1 ? String(sections[0].id) : "");
  const [no, setNo] = useState("");
  const [roll, setRoll] = useState("");
  const dup = !!state?.error?.startsWith("DUPLICATE:");
  useEffect(() => { if (state?.ok) router.refresh(); }, [state, router]);
  return (
    <form action={run} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="offer" value={offer} /><input type="hidden" name="application" value={application} />
      <div><label htmlFor="section_id" className={labelCls}>Section<Req /></label>
        <select id="section_id" name="section_id" required value={section} onChange={(e) => setSection(e.target.value)} className={inputCls}>
          <option value="" disabled>Choose</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div><label htmlFor="admission_no" className={labelCls}>Admission number<Req /></label>
        <input id="admission_no" name="admission_no" required maxLength={30} value={no} onChange={(e) => setNo(e.target.value)} className={inputCls} />
        {recent.length > 0 && <p className="mt-1 text-[12px] text-cx-muted">Latest used: {recent.join(", ")}</p>}</div>
      <div><label htmlFor="roll" className={labelCls}>Roll number</label>
        <input id="roll" name="roll" type="number" min={1} max={9999} value={roll} onChange={(e) => setRoll(e.target.value)} className={inputCls} /></div>
      <div className="sm:col-span-3"><Buttons dup={dup} />
        {state?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{state.error}</p>}</div>
    </form>
  );
}
