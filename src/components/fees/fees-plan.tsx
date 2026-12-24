"use client";
import { useId, useState, useTransition } from "react";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { grantConcession, raiseInstalment, removeConcession } from "@/app/dashboard/fees/actions";
import { Card, Empty, Fld, Note } from "@/ui/parts";
import { fmtDay, type ConcessionType, type Instalment, type StudentConcession } from "@/components/fees/shared";
import { AskButton } from "@/components/student/ask-button";

const OFF = "disabled:cursor-not-allowed disabled:opacity-50";
type ClassOpt = { id: number; name: string };
type SectionOpt = { id: number; name: string; class_id: number };

// ---------------------------------------------------------------------------
// Raise an instalment (Fees > Raise fees, new visual language)
// ---------------------------------------------------------------------------
export function InstalmentRaise({ instalments, classes, sections, enrolled }: { instalments: Instalment[]; classes: ClassOpt[]; sections: SectionOpt[]; enrolled: number }) {
  const inst = useInst();
  const uid = useId();
  const next = instalments.find((i) => i.raised < enrolled) ?? instalments[0];
  const [insId, setInsId] = useState<number | "">(next?.id ?? "");
  const [classId, setClassId] = useState<number | "">("");
  const [sectionId, setSectionId] = useState<number | "">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!instalments.length) return (
    <Card title="Instalments" className="flex flex-col">
      <Empty icon="fees" title="No instalments yet" action={<a className="ct-link" href="/dashboard/settings/fees/instalments">Set up instalments</a>} />
    </Card>
  );
  const raise = () => {
    if (!insId) return;
    setMsg(null);
    start(async () => {
      const res = await raiseInstalment({ instalmentId: insId, classId: sectionId ? null : classId || null, sectionId: sectionId || null });
      setMsg(res.ok
        ? { ok: true, text: res.created ? `${res.created} ${res.created === 1 ? "bill" : "bills"} raised` : "Everyone there already has it" }
        : { ok: false, text: res.error });
    });
  };
  return (
    <Card title="Instalments" meta={`${enrolled.toLocaleString("en-IN")} students this year`}>
      <ul className="mt-3">
        {instalments.map((i) => {
          const done = enrolled > 0 && i.raised >= enrolled;
          return (
            <li key={i.id}>
              <button type="button" onClick={() => setInsId(i.id)} aria-pressed={insId === i.id}
                className={`ct-row-link -mx-2 flex w-[calc(100%+16px)] items-center gap-3 px-2 py-2.5 text-left ${insId === i.id ? "bg-[var(--ct-paper)]" : ""}`}>
                <span className="w-40 min-w-0 truncate text-[14px] font-medium">{i.name}</span>
                <span className="ct-meta w-24 shrink-0">Due {fmtDay(i.due_date).replace(/ \d{4}$/, "")}</span>
                <span className="ct-meta w-10 shrink-0 text-right tabular-nums">{i.share_pct}%</span>
                <span className="min-w-0 flex-1"><span className={`ct-track block${done ? " is-done" : ""}`}><i style={{ width: `${enrolled ? Math.min(100, (i.raised / enrolled) * 100) : 0}%` }} /></span></span>
                <span className={`w-24 shrink-0 text-right text-[12px] ${i.raised ? "text-[var(--ct-text-2)]" : "text-[var(--ct-faint)]"}`}>{i.raised ? `${i.raised} of ${enrolled}` : "Not raised"}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-[var(--ct-line)] pt-4">
        <Fld label="Instalment" htmlFor={`${uid}-f4`} className="w-44">
          <select required id={`${uid}-f4`} className="ct-select w-full" value={insId} onChange={(e) => setInsId(Number(e.target.value) || "")}>{instalments.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        </Fld>
        <Fld label="For" htmlFor={`${uid}-f5`} className="w-40">
          <select id={`${uid}-f5`} className="ct-select w-full" value={classId} onChange={(e) => { setClassId(Number(e.target.value) || ""); setSectionId(""); }}>
            <option value="">{higherWords("Whole school", inst)}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Fld>
        {classId !== "" && <Fld label="Section" htmlFor={`${uid}-f6`} className="w-36">
          <select id={`${uid}-f6`} className="ct-select w-full" value={sectionId} onChange={(e) => setSectionId(Number(e.target.value) || "")}>
            <option value="">All sections</option>{sections.filter((s) => s.class_id === classId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Fld>}
        <button type="button" className={`ct-btn ct-btn-primary ${OFF}`} disabled={pending || !insId} onClick={raise}>{pending ? "Raising" : "Raise"}</button>
      </div>
      {msg && <div className="mt-3"><Note ok={msg.ok}>{msg.text}</Note></div>}
      <p className="ct-meta mt-3">Concessions come off. Students who already have it are skipped, so raise again after new admissions.</p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// A student's concessions (Collect, new visual language)
// ---------------------------------------------------------------------------
export function StudentConcessions({ studentId, granted, types }: { studentId: number; granted: StudentConcession[]; types: ConcessionType[] }) {
  const uid = useId();
  const available = types.filter((t) => t.active && !granted.some((g) => g.typeId === t.id));
  const [typeId, setTypeId] = useState<number | "">(available[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true; pending?: boolean } | { ok: false; error: string }>, after?: () => void) => {
    setError(null); setInfo(null);
    start(async () => {
      const res = await fn();
      if (res.ok) { after?.(); setInfo(res.pending ? "Sent for approval" : "Saved"); } else setError(res.error);
    });
  };
  if (!types.length && !granted.length) return null;
  return (
    <Card title="Concessions" meta="This year">
      {granted.length === 0 ? <p className="ct-meta mt-3">None given</p> : (
        <ul className="mt-3">{granted.map((g) => (
          <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ct-line)] py-2.5">
            <div>
              <div className="text-[14px]">{g.name} <span className="ct-meta">{g.detail}</span></div>
              {(g.isAuto || g.note) && <div className="ct-meta">{g.isAuto ? "Younger sibling, given automatically" : g.note}</div>}
              {g.pending && <span className="ct-needs">Waiting for approval</span>}
            </div>
            <AskButton size={28} kind="danger" icon="trash" label="Remove" name={`Remove ${g.name}`} ask={`Remove ${g.name}?`} disabled={pending} act={() => removeConcession(g.id)} after={() => { setError(null); setInfo("Saved"); }} />
          </li>
        ))}</ul>
      )}
      {available.length > 0 && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Fld label="Give a concession" htmlFor={`${uid}-f7`} className="w-52">
            <select required id={`${uid}-f7`} className="ct-select w-full" value={typeId} onChange={(e) => setTypeId(Number(e.target.value) || "")}>{available.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </Fld>
          <Fld label="Reason (optional)" htmlFor={`${uid}-f8`} className="min-w-[160px] flex-1"><input id={`${uid}-f8`} className="ct-input w-full" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Fld>
          <button type="button" className={`ct-btn ${OFF}`} disabled={pending || !typeId} onClick={() => typeId && run(() => grantConcession({ studentId, typeId, note }), () => setNote(""))}>Give</button>
        </div>
      )}
      {info && <div className="mt-3"><Note ok>{info}</Note></div>}
      {error && <div className="mt-3"><Note ok={false}>{error}</Note></div>}
      <p className="ct-meta mt-3">Once approved it also lowers bills already raised. Anything paid above becomes credit.</p>
    </Card>
  );
}
