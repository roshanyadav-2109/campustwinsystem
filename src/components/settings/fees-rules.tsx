"use client";
// The other three parts of the fee settings: when the year's fees fall due, who pays less, and what is added to a bill paid late.
import { useState } from "react";
import { Btn, IconBtn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Checkbox, Choices } from "@/ui/kit";
import { None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, State, useAct } from "@/components/student/records";
import { previewLateRule, saveConcessionType, saveInstalments, saveLateRule } from "@/app/dashboard/fees/actions";
import { fmtDay, fmtMoney, type ConcessionType, type FeeHead, type Instalment, type LateRule } from "@/components/fees/shared";
import { FeesHead } from "./fees-head";
import { FormGroup, PanelForm, SaveBar, useDraft, Whole } from "./kit";

type Act = ReturnType<typeof useAct>;

// ------------------------------------------------------------------ instalments
type Row = { key: string; id?: number; name: string; dueDate: string; share: string; locked: boolean };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const addMonths = (iso: string, n: number) => { const [y, m] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 10)).toISOString().slice(0, 10); };
// Equal shares that add up to exactly 100.
const shares = (n: number) => { const each = Math.floor((100 / n) * 1000) / 1000; return Array.from({ length: n }, (_, i) => (i === n - 1 ? Math.round((100 - each * (n - 1)) * 1000) / 1000 : each)); };
const even = (n: number, step: number, name: (i: number, date: string) => string) => (start: string) => shares(n).map((share, i) => { const dueDate = addMonths(start, i * step); return { name: name(i, dueDate), dueDate, share }; });
const PRESETS = [
  { label: "Once a year", build: even(1, 0, () => "Annual fees") },
  { label: "Two terms", build: even(2, 6, (i) => `Term ${i + 1}`) },
  { label: "Three terms", build: even(3, 4, (i) => `Term ${i + 1}`) },
  { label: "Every three months", build: even(4, 3, (i) => `Quarter ${i + 1}`) },
  { label: "Every month", build: even(12, 1, (_, d) => `${MONTHS[Number(d.slice(5, 7)) - 1]} fees`) },
];

export function Instalments({ instalments, yearStart, yearName }: { instalments: Instalment[]; yearStart: string; yearName: string }) {
  const act = useAct();
  const draft = useDraft<Row[]>(instalments.map((i) => ({ key: `i${i.id}`, id: i.id, name: i.name, dueDate: i.due_date, share: String(i.share_pct), locked: i.raised > 0 })));
  const rows = draft.value, started = rows.some((r) => r.locked);
  const total = Math.round(rows.reduce((n, r) => n + (Number(r.share) || 0), 0) * 1000) / 1000, full = Math.abs(total - 100) < 0.001;
  const set = (key: string, patch: Partial<Row>) => draft.set((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <div>
      <FeesHead at="/instalments" actions={rows.length > 0 && <Btn icon="plus" onClick={() => draft.set((rs) => [...rs, { key: `n${Date.now()}`, name: "", dueDate: addMonths(rs[rs.length - 1]?.dueDate ?? yearStart, rs.length ? 1 : 0), share: "", locked: false }])}>Add an instalment</Btn>} />
      {!started && (
        <section aria-label="Start from" className="mb-7">
          <h2 className="t-h2 mb-3 text-ink-900">{rows.length ? "Start again from" : `How are the fees of ${yearName} paid?`}</h2>
          <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <Btn key={p.label} onClick={() => draft.set(p.build(yearStart).map((r, i) => ({ key: `n${Date.now()}${i}`, name: r.name, dueDate: r.dueDate, share: String(r.share), locked: false })))}>{p.label}</Btn>)}</div>
        </section>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto lg:max-w-[880px]">
          <table className="kc-table w-full text-left" aria-label={`Instalments of ${yearName}`}>
            <thead><tr><th scope="col">Instalment</th><th scope="col">Last day to pay</th><th scope="col" className="text-right">Part of the year, %</th><th className="w-28"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (r.locked ? (
                <tr key={r.key}><th scope="row">{r.name}</th><td>{fmtDay(r.dueDate)}</td><td className="text-right tabular">{r.share}</td><td>Billed</td></tr>
              ) : (
                <tr key={r.key}>
                  <td><Input required className="h-9 w-full!" aria-label="Name of the instalment" maxLength={60} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} /></td>
                  <td><Input required className="h-9 w-44!" type="date" aria-label={`Last day to pay ${r.name}`} value={r.dueDate} onChange={(e) => set(r.key, { dueDate: e.target.value })} /></td>
                  <td><Input required className="ml-auto h-9 w-28! text-right tabular" inputMode="decimal" aria-label={`Part of the year in ${r.name}`} value={r.share} onChange={(e) => set(r.key, { share: e.target.value })} /></td>
                  <td><IconBtn icon="trash" label={`Remove ${r.name || "this instalment"}`} onClick={() => draft.set((rs) => rs.filter((x) => x.key !== r.key))} /></td>
                </tr>
              )))}
              <tr><th scope="row">Total</th><td /><td className="text-right font-semibold tabular">{full ? <span className="pr-3.5">{total}</span> : <span className="flex justify-end"><State kind="act" word={`${total}, it must be 100`} /></span>}</td><td /></tr>
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="mt-4 max-w-[720px]">A fee charged once a year is in the first instalment in full. {started && "An instalment that is billed cannot be changed."}</p>}
      <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(() => saveInstalments(rows.map((r) => ({ id: r.id, name: r.name, dueDate: r.dueDate, sharePct: Number(r.share) }))), draft.keep, "Instalments saved")} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

// ------------------------------------------------------------------ concessions
export function Concessions({ types, heads }: { types: ConcessionType[]; heads: FeeHead[] }) {
  const act = useAct();
  const nameOf = new Map(heads.map((h) => [h.id, h.name]));
  return (
    <div>
      <FeesHead at="/concessions" actions={<PanelButton label="Add a concession" icon="plus"><ConcessionForm act={act} heads={heads} /></PanelButton>} />
      <Records label="Concessions" none="No concessions yet. Add one for brothers and sisters, or for children of staff." onOpen={() => act.setProblem(null)}
        columns={[{ label: "Concession", width: "28%" }, { label: "Less", align: "right" }, { label: "On" }, { label: "Given" }, { label: "In use", align: "center" }]}
        rows={types.map((t) => ({
          id: t.id, name: t.name, cells: [t.name, t.kind === "percent" ? `${t.value}%` : `${fmtMoney(t.value)} a year`, t.head_ids?.length ? t.head_ids.map((id) => nameOf.get(id)).filter(Boolean).join(", ") : "All fees",
            t.auto_rule === "sibling" ? "By itself, from the second child" : "To a student, by the office", t.active ? <State key="u" kind="ok" word="In use" /> : "Off"],
          body: <ConcessionForm key={JSON.stringify(t)} act={act} heads={heads} t={t} />,
        }))} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
function ConcessionForm({ act, heads, t }: { act: Act; heads: FeeHead[]; t?: ConcessionType }) {
  const close = useClosePanel();
  const [d, setD] = useState({ name: t?.name ?? "", kind: t?.kind ?? ("percent" as ConcessionType["kind"]), value: t ? String(t.value) : "", heads: t?.head_ids ?? ([] as number[]), sibling: t?.auto_rule === "sibling", active: t?.active ?? true });
  const save = () => act.run(() => saveConcessionType({ id: t?.id, name: d.name, kind: d.kind, value: Number(d.value), headIds: d.heads.length ? d.heads : null, sibling: d.sibling, active: d.active }), t ? undefined : close, `${d.name.trim()} ${t ? "saved" : "added"}`);
  return (
    <PanelForm act={act} save={t ? "Save" : "Add the concession"} ready={!!d.name.trim() && !!d.value} onSave={save}>
      <Field label="Name" htmlFor="con-name"><Input id="con-name" required maxLength={60} placeholder="Brothers and sisters" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
      <div><p className="kc-label mb-2 font-semibold">How much less</p><Choices label="How much less" value={d.kind} onChange={([v]) => setD({ ...d, kind: v as ConcessionType["kind"] })} options={[{ value: "percent", label: "A part, in %" }, { value: "amount", label: "An amount a year" }]} /></div>
      <Field label={d.kind === "percent" ? "Percent" : "Amount a year, ₹"} htmlFor="con-value"><Input id="con-value" required inputMode="decimal" value={d.value} onChange={(e) => setD({ ...d, value: e.target.value })} /></Field>
      <fieldset>
        <legend className="kc-label mb-1 font-semibold">On which fees</legend>
        <Checkbox label="All fees" checked={d.heads.length === 0} onChange={() => setD({ ...d, heads: [] })} />
        <div className="grid sm:grid-cols-2">{heads.filter((h) => h.is_active).map((h) => <Checkbox key={h.id} label={h.name} checked={d.heads.includes(h.id)} onChange={(e) => setD({ ...d, heads: e.target.checked ? [...d.heads, h.id] : d.heads.filter((x) => x !== h.id) })} />)}</div>
      </fieldset>
      <Checkbox className="flex" label="Give it by itself from the second child of a family" help="The younger children get it, by date of birth." checked={d.sibling} onChange={(e) => setD({ ...d, sibling: e.target.checked })} />
      {t && <Checkbox className="flex" label="In use" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} />}
      <p>It comes off when an instalment is billed. Bills already made stay as they are.</p>
    </PanelForm>
  );
}

// ------------------------------------------------------------------ late fee
export function LateFee({ rule }: { rule: LateRule | null }) {
  const act = useAct(), look = useAct();
  const draft = useDraft({ enabled: rule?.enabled ?? false, kind: rule?.kind ?? ("per_week" as LateRule["kind"]), amount: rule ? String(rule.amount) : "", max: rule?.max_amount != null ? String(rule.max_amount) : "", grace: String(rule?.grace_days ?? 0), includeOld: !!rule && rule.applies_from === null });
  const [preview, setPreview] = useState<string | null>(null);
  const v = draft.value, grace = Number(v.grace) || 0;
  const set = (patch: Partial<typeof v>) => { setPreview(null); draft.set({ ...v, ...patch }); };
  const input = () => ({ enabled: v.enabled, kind: v.kind, amount: Number(v.amount), maxAmount: v.max.trim() ? Number(v.max) : null, graceDays: Number(v.grace), includeOld: v.includeOld });
  const check = () => look.make(async () => {
    const r = await previewLateRule(input());
    if (!r.ok) return r.error;
    setPreview(r.invoices ? `Today this adds ${fmtMoney(r.extra)} in all, on ${r.invoices} ${r.invoices === 1 ? "bill" : "bills"}.` : "Today this adds nothing to any bill.");
  });
  const save = () => act.run(async () => {
    const r = await saveLateRule(input());
    return r.ok ? { ok: true, message: v.enabled ? `Saved. Late fees were added to ${r.applied} ${r.applied === 1 ? "bill" : "bills"} now, and are brought up to date every night.` : "Saved. No late fee is charged." } : r;
  }, draft.keep);
  return (
    <div>
      <FeesHead at="/late-fee" />
      <FormGroup title="Bills paid late">
        <Whole><Choices label="Bills paid late" value={v.enabled ? "yes" : "no"} onChange={([x]) => set({ enabled: x === "yes" })} options={[{ value: "no", label: "No late fee" }, { value: "yes", label: "Charge a late fee" }]} /></Whole>
        {!v.enabled && !draft.changed && <Whole><None>A bill paid after its last day costs the same.</None></Whole>}
      </FormGroup>
      {v.enabled && (
        <>
          <FormGroup title="How much">
            <Field label="Amount, ₹" htmlFor="late-a"><Input id="late-a" required inputMode="decimal" value={v.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
            <Field label="Charged" htmlFor="late-k"><Select id="late-k" value={v.kind} onChange={(e) => set({ kind: e.target.value as LateRule["kind"] })}><option value="per_week">For every week late</option><option value="per_month">For every month late</option><option value="once">Once</option></Select></Field>
            <Field label="At most on one bill, ₹" htmlFor="late-m" hint="Leave empty for no limit."><Input id="late-m" inputMode="decimal" value={v.max} onChange={(e) => set({ max: e.target.value })} /></Field>
            <Field label="Extra days before it starts" htmlFor="late-g"><Input id="late-g" inputMode="numeric" value={v.grace} onChange={(e) => set({ grace: e.target.value })} /></Field>
            <Whole><Checkbox label="Also on bills that were late before this was turned on" checked={v.includeOld} onChange={(e) => set({ includeOld: e.target.checked })} /></Whole>
          </FormGroup>
          <FormGroup title="What it means">
            <Whole>
              {v.amount && <p>{fmtMoney(Number(v.amount) || 0)} {v.kind === "once" ? "once" : v.kind === "per_week" ? "for every week" : "for every month"}{v.max ? `, up to ${fmtMoney(Number(v.max) || 0)}` : ""}, starting {grace} {grace === 1 ? "day" : "days"} after the last day to pay. It can be taken off a bill, with a reason.</p>}
              <div className="mt-3 flex flex-wrap items-center gap-4"><Btn disabled={look.pending || !v.amount} onClick={check}>See what this adds today</Btn>{preview && <p role="status" className="font-semibold">{preview}</p>}</div>
              {look.problem && <p role="alert" className="mt-3">{look.problem}</p>}
            </Whole>
          </FormGroup>
        </>
      )}
      <SaveBar changed={draft.changed} act={act} disabled={v.enabled && !v.amount} onUndo={() => { setPreview(null); draft.undo(); }} onSave={save} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
