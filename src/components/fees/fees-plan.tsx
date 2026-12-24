"use client";
import { useId, useState, useTransition } from "react";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { Card as OldCard, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  grantConcession, previewLateRule, raiseInstalment, removeConcession, saveConcessionType, saveFeeHeadOptions, saveInstalments, saveLateRule,
} from "@/app/dashboard/fees/actions";
import { Card, Empty, Fld, IconBtn, Note } from "@/ui/parts";
import { fmtDay, fmtMoney, type ConcessionType, type FeeHead, type Instalment, type LateRule, type StudentConcession } from "@/components/fees/shared";
import { AskButton } from "@/components/student/ask-button";

const ERR = "text-[13px] text-down";
const OK = "text-[13px] font-medium text-up";
const TH = "pb-2 pr-3 text-left text-[12px] font-semibold text-muted";
const OFF = "disabled:cursor-not-allowed disabled:opacity-50";
// InstalmentPlanner, HeadOptions, ConcessionTypesManager and LateFeeCard are used by Settings only and keep the
// older parts until Settings is redesigned. InstalmentRaise and StudentConcessions (Fees pages) are in the new language.
type ClassOpt = { id: number; name: string };
type SectionOpt = { id: number; name: string; class_id: number };

// ---------------------------------------------------------------------------
// The year's instalment plan
// ---------------------------------------------------------------------------
type Row = { key: string; id?: number; name: string; dueDate: string; share: string; locked: boolean };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function addMonths(iso: string, n: number) {
  const [y, m] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 10));
  return d.toISOString().slice(0, 10);
}
// Equal shares that add up to exactly 100.
function shares(n: number) {
  const each = Math.floor((100 / n) * 1000) / 1000;
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? Math.round((100 - each * (n - 1)) * 1000) / 1000 : each));
}
const PRESETS: { label: string; build: (start: string) => { name: string; dueDate: string; share: number }[] }[] = [
  { label: "Once a year", build: (s) => [{ name: "Annual fees", dueDate: addMonths(s, 0), share: 100 }] },
  { label: "Two terms", build: (s) => shares(2).map((sh, i) => ({ name: `Term ${i + 1}`, dueDate: addMonths(s, i * 6), share: sh })) },
  { label: "Three terms", build: (s) => shares(3).map((sh, i) => ({ name: `Term ${i + 1}`, dueDate: addMonths(s, i * 4), share: sh })) },
  { label: "Quarterly", build: (s) => shares(4).map((sh, i) => ({ name: `Quarter ${i + 1}`, dueDate: addMonths(s, i * 3), share: sh })) },
  { label: "Monthly", build: (s) => shares(12).map((sh, i) => { const d = addMonths(s, i); return { name: `${MONTHS[Number(d.slice(5, 7)) - 1]} fees`, dueDate: d, share: sh }; }) },
];

export function InstalmentPlanner({ instalments, yearStart, yearName }: { instalments: Instalment[]; yearStart: string; yearName: string }) {
  const initial = (): Row[] => instalments.map((i) => ({ key: `i${i.id}`, id: i.id, name: i.name, dueDate: i.due_date, share: String(i.share_pct), locked: i.raised > 0 }));
  const [rows, setRows] = useState<Row[]>(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const locked = rows.filter((r) => r.locked);
  const total = Math.round(rows.reduce((n, r) => n + (Number(r.share) || 0), 0) * 1000) / 1000;
  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const applyPreset = (p: (typeof PRESETS)[number]) => {
    if (locked.length) return;
    setRows(p.build(yearStart).map((r, i) => ({ key: `n${Date.now()}${i}`, name: r.name, dueDate: r.dueDate, share: String(r.share), locked: false })));
    setMsg(null);
  };
  const save = () => {
    setMsg(null);
    start(async () => {
      const res = await saveInstalments(rows.map((r) => ({ id: r.id, name: r.name, dueDate: r.dueDate, sharePct: Number(r.share) })));
      setMsg(res.ok ? { ok: true, text: "Instalments saved." } : { ok: false, text: res.error });
    });
  };
  return (
    <OldCard>
      <CardHeader eyebrow="Instalments" title={`How the year's fees are collected, ${yearName}`} />
      <CardBody className="space-y-4">
        {!locked.length && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-ink-700">Start from</span>
            {PRESETS.map((p) => <Button key={p.label} size="sm" variant="subtle" onClick={() => applyPreset(p)}>{p.label}</Button>)}
          </div>
        )}
        {rows.length === 0 ? <p className="text-[13px] text-ink-500">No instalments yet. Pick a start above.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead><tr><th className={TH}>Name <span className="text-cx-bad">*</span></th><th className={TH}>Due date <span className="text-cx-bad">*</span></th><th className={TH}>Share of the year <span className="text-cx-bad">*</span></th><th className={TH} /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-hair">
                    <td className="py-1.5 pr-3">{r.locked ? <span className="text-ink-900">{r.name}</span> : <Input required className="h-8" aria-label="Instalment name" maxLength={60} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} />}</td>
                    <td className="py-1.5 pr-3">{r.locked ? <span className="tabular">{fmtDay(r.dueDate)}</span> : <Input required className="h-8 w-40" type="date" aria-label={`Due date of ${r.name}`} value={r.dueDate} onChange={(e) => set(r.key, { dueDate: e.target.value })} />}</td>
                    <td className="py-1.5 pr-3">{r.locked ? <span className="tabular">{r.share}%</span> : (
                      <span className="flex items-center gap-1"><Input required className="h-8 w-24" inputMode="decimal" aria-label={`Share of ${r.name}`} value={r.share} onChange={(e) => set(r.key, { share: e.target.value })} />%</span>
                    )}</td>
                    <td className="py-1.5 text-right">{r.locked
                      ? <span className="text-[12px] text-ink-500">Raised</span>
                      : <IconBtn icon="trash" label={`Remove ${r.name || "this instalment"}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="ghost" onClick={() => setRows((rs) => [...rs, { key: `n${Date.now()}`, name: "", dueDate: addMonths(rs[rs.length - 1]?.dueDate ?? yearStart, rs.length ? 1 : 0), share: "", locked: false }])}>Add an instalment</Button>
          <span className={`text-[13px] tabular ${Math.abs(total - 100) < 0.001 ? "text-ink-700" : "text-down"}`}>Total {total}%</span>
          <span className="flex-1" />
          <Button disabled={pending} onClick={save}>{pending ? "Saving…" : "Save instalments"}</Button>
        </div>
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? OK : ERR}>{msg.text}</p>}
        <p className="text-[12px] text-muted">Each head is split by these shares. The last instalment takes leftover paise. A once-a-year head goes in full on the first instalment. Raised instalments cannot be changed.</p>
      </CardBody>
    </OldCard>
  );
}

// ---------------------------------------------------------------------------
// How each head is charged
// ---------------------------------------------------------------------------
export function HeadOptions({ heads }: { heads: FeeHead[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (h: FeeHead, patch: Partial<FeeHead>) => {
    setError(null);
    start(async () => {
      const res = await saveFeeHeadOptions({ id: h.id, charge: patch.charge ?? h.charge, isTuition: patch.is_tuition ?? h.is_tuition });
      if (!res.ok) setError(res.error);
    });
  };
  if (!heads.length) return null;
  return (
    <OldCard>
      <CardHeader title="How each head is charged" />
      <CardBody className="space-y-2">
        <ul>
          {heads.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-3 border-b border-hair py-2 last:border-0">
              <span className="min-w-32 flex-1 text-[14px] text-ink-900">{h.name}</span>
              <Select className="h-8 w-60" aria-label={`How ${h.name} is charged`} disabled={pending} value={h.charge} onChange={(e) => save(h, { charge: e.target.value as FeeHead["charge"] })}>
                <option value="split">Split across the instalments</option>
                <option value="once">Once a year, on the first instalment</option>
              </Select>
              <label className="flex items-center gap-1.5 text-[13px] text-ink-700">
                <input type="checkbox" disabled={pending} checked={h.is_tuition} onChange={(e) => save(h, { is_tuition: e.target.checked })} /> Tuition fee
              </label>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className={ERR}>{error}</p>}
        <p className="hidden text-[12px] text-muted sm:block">Tuition fees are listed separately on the yearly certificate for income tax.</p>
      </CardBody>
    </OldCard>
  );
}

// ---------------------------------------------------------------------------
// Concession types
// ---------------------------------------------------------------------------
type Draft = { id?: number; name: string; kind: "percent" | "amount"; value: string; heads: number[]; sibling: boolean; active: boolean };
const blank: Draft = { name: "", kind: "percent", value: "", heads: [], sibling: false, active: true };

export function ConcessionTypesManager({ types, heads }: { types: ConcessionType[]; heads: FeeHead[] }) {
  const uid = useId();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const headName = new Map(heads.map((h) => [h.id, h.name]));
  const save = () => {
    if (!draft) return;
    setError(null);
    start(async () => {
      const res = await saveConcessionType({ id: draft.id, name: draft.name, kind: draft.kind, value: Number(draft.value), headIds: draft.heads.length ? draft.heads : null, sibling: draft.sibling, active: draft.active });
      if (res.ok) setDraft(null); else setError(res.error);
    });
  };
  return (
    <OldCard>
      <CardHeader title="Concessions" action={!draft && <Button size="sm" variant="subtle" onClick={() => setDraft({ ...blank })}>Add a concession</Button>} />
      <CardBody className="space-y-3">
        {types.length === 0 && !draft && <p className="text-[13px] text-ink-500">None yet. For example a sibling discount or staff child concession.</p>}
        <ul>
          {types.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair py-2 last:border-0">
              <div className="min-w-0">
                <div className={`text-[14px] ${t.active ? "text-ink-900" : "text-muted line-through"}`}>{t.name}</div>
                <div className="text-[12px] text-ink-500">
                  {t.kind === "percent" ? `${t.value}% off` : `${fmtMoney(t.value)} off a year`}
                  {t.head_ids?.length ? ` on ${t.head_ids.map((id) => headName.get(id) ?? "").filter(Boolean).join(", ")}` : " on all heads"}
                  {t.auto_rule === "sibling" ? " given automatically to the second child onwards" : ""}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setDraft({ id: t.id, name: t.name, kind: t.kind, value: String(t.value), heads: t.head_ids ?? [], sibling: t.auto_rule === "sibling", active: t.active })}>Edit</Button>
            </li>
          ))}
        </ul>
        {draft && (
          <div className="space-y-3 rounded-sm border border-hair p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_150px_130px]">
              <Field label="Name" htmlFor={`${uid}-f1`}><Input required id={`${uid}-f1`} value={draft.name} maxLength={60} placeholder="For example, Sibling discount" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <Field label="Type" htmlFor={`${uid}-f2`}>
                <Select id={`${uid}-f2`} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft["kind"] })}>
                  <option value="percent">Percentage off</option>
                  <option value="amount">Amount off a year</option>
                </Select>
              </Field>
              <Field label={draft.kind === "percent" ? "Percent" : "Rupees a year"} htmlFor={`${uid}-f3`}><Input required id={`${uid}-f3`} inputMode="decimal" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} /></Field>
            </div>
            <fieldset>
              <legend className="mb-1 text-[13px] font-medium text-ink-700">Applies to</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={draft.heads.length === 0} onChange={() => setDraft({ ...draft, heads: [] })} /> All heads</label>
                {heads.filter((h) => h.is_active).map((h) => (
                  <label key={h.id} className="flex items-center gap-1.5 text-[13px]">
                    <input type="checkbox" checked={draft.heads.includes(h.id)} onChange={(e) => setDraft({ ...draft, heads: e.target.checked ? [...draft.heads, h.id] : draft.heads.filter((x) => x !== h.id) })} /> {h.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={draft.sibling} onChange={(e) => setDraft({ ...draft, sibling: e.target.checked })} /> Give automatically to the second child onwards in a family (younger children, by date of birth)</label>
            {draft.id && <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> In use</label>}
            <div className="flex gap-2">
              <Button disabled={pending || !draft.name.trim() || !draft.value} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
              <Button variant="ghost" disabled={pending} onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
            </div>
          </div>
        )}
        {error && <p role="alert" className={ERR}>{error}</p>}
        <p className="text-[12px] text-muted">Concessions come off when an instalment is raised. Bills already raised stay as they are.</p>
      </CardBody>
    </OldCard>
  );
}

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

// ---------------------------------------------------------------------------
// Late fee rule
// ---------------------------------------------------------------------------
export function LateFeeCard({ rule }: { rule: LateRule | null }) {
  const uid = useId();
  const [enabled, setEnabled] = useState(rule?.enabled ?? false);
  const [kind, setKind] = useState<LateRule["kind"]>(rule?.kind ?? "per_week");
  const [amount, setAmount] = useState(rule ? String(rule.amount) : "");
  const [max, setMax] = useState(rule?.max_amount != null ? String(rule.max_amount) : "");
  const [grace, setGrace] = useState(String(rule?.grace_days ?? 0));
  const [includeOld, setIncludeOld] = useState(!!rule && rule.applies_from === null);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const input = () => ({ enabled, kind, amount: Number(amount), maxAmount: max.trim() ? Number(max) : null, graceDays: Number(grace), includeOld });
  const touch = () => setPreview(null);
  const check = () => {
    setMsg(null); setPreview(null);
    start(async () => {
      const res = await previewLateRule(input());
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setPreview(res.invoices ? `This would add late fees to ${res.invoices} ${res.invoices === 1 ? "bill" : "bills"} today, ${fmtMoney(res.extra)} in all.` : "This would not add a late fee to any bill today.");
    });
  };
  const save = () => {
    setMsg(null);
    start(async () => {
      const res = await saveLateRule(input());
      setMsg(res.ok
        ? { ok: true, text: enabled ? `Saved. Late fees were added to ${res.applied} ${res.applied === 1 ? "bill" : "bills"} now, and are kept up to date every night.` : "Saved. Late fees are switched off." }
        : { ok: false, text: res.error });
    });
  };
  const unit = kind === "once" ? "once" : kind === "per_week" ? "for every week late" : "for every month late";
  const g = Number(grace) || 0;
  return (
    <OldCard>
      <CardHeader title="Late fee" />
      <CardBody className="space-y-3">
        <label className="flex items-center gap-2 text-[14px] font-medium text-ink-900">
          <input type="checkbox" checked={enabled} onChange={(e) => { setEnabled(e.target.checked); touch(); }} /> Charge a late fee on bills paid after their due date
        </label>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="How" htmlFor={`${uid}-k`}>
            <Select id={`${uid}-k`} value={kind} onChange={(e) => { setKind(e.target.value as LateRule["kind"]); touch(); }}>
              <option value="per_week">Every week late</option>
              <option value="per_month">Every month late</option>
              <option value="once">Once</option>
            </Select>
          </Field>
          <Field label="Amount (₹)" htmlFor={`${uid}-a`}><Input required id={`${uid}-a`} inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); touch(); }} /></Field>
          <Field label="At most (₹, optional)" htmlFor={`${uid}-m`}><Input id={`${uid}-m`} inputMode="decimal" value={max} onChange={(e) => { setMax(e.target.value); touch(); }} /></Field>
          <Field label="Days of grace" htmlFor={`${uid}-g`}><Input id={`${uid}-g`} inputMode="numeric" value={grace} onChange={(e) => { setGrace(e.target.value); touch(); }} /></Field>
        </div>
        {amount && <p className="text-[13px] text-ink-700">{fmtMoney(Number(amount) || 0)} {unit}{max ? `, up to ${fmtMoney(Number(max) || 0)} on a bill` : ""}, starting {g} {g === 1 ? "day" : "days"} after the due date.</p>}
        <label className="flex items-center gap-2 text-[13px] text-ink-700">
          <input type="checkbox" checked={includeOld} onChange={(e) => { setIncludeOld(e.target.checked); touch(); }} /> Also charge bills that were already overdue before late fees were switched on
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="subtle" disabled={pending || !amount} onClick={check}>See what this adds</Button>
          <Button disabled={pending || (enabled && !amount)} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
        </div>
        {preview && <p role="status" className="text-[13px] font-medium text-ink-900">{preview}</p>}
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? OK : ERR}>{msg.text}</p>}
        <p className="text-[12px] text-muted">Waive a late fee on any bill, with a reason. It is not added back.</p>
      </CardBody>
    </OldCard>
  );
}
