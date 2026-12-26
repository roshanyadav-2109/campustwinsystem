"use client";
// Fee amounts: what each class pays for each fee, in one table, kept until Save; and under it the fees themselves (name, how it is
// charged, whether it is tuition, whether it is used).
import { useState } from "react";
import Link from "@/components/ui/hover-link";
import { Btn } from "@/ui/parts";
import { Field, Input } from "@/components/ui/field";
import { Choices } from "@/ui/kit";
import { None, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Line, Notice, State, useAct } from "@/components/student/records";
import { lastYearFeeAmounts, saveFeeHead, saveFeeHeadOptions, saveFeeStructure } from "@/app/dashboard/fees/actions";
import { fmtMoney, type FeeHead } from "@/components/fees/shared";
import { FeesHead } from "./fees-head";
import { LiveSwitch, PanelForm, SaveBar, SettingRow } from "./kit";

type Act = ReturnType<typeof useAct>;
const HOW = { split: "Over the instalments", once: "Once a year" } as const;

export function FeeAmounts({ classes, heads, amounts, yearName, transport }: {
  classes: { id: number; name: string }[]; heads: FeeHead[]; /** "class:fee" to amount */ amounts: Record<string, string>; yearName: string;
  /** a fee for the bus as well as a price for each route bills riders twice */ transport: { name: string; paidRoutes: boolean } | null;
}) {
  const act = useAct();
  const live = heads.filter((h) => h.is_active);
  return (
    <div>
      <FeesHead at="" actions={<PanelButton label="Add a fee" icon="plus"><NewFee act={act} /></PanelButton>} />
      {transport && (
        <Line bad>
          {transport.paidRoutes ? <>{transport.name} is charged to every student, and the bus routes also charge their riders. Turn {transport.name} off below, so that riders do not pay twice.</>
            : <>Charge the bus by its route, so that only riders pay. Set the yearly fee of each route in <Link href="/dashboard/settings/transport" className="underline underline-offset-2">Buses and routes</Link>, then turn {transport.name} off below.</>}
        </Line>
      )}
      <Amounts classes={classes} heads={live} saved={amounts} yearName={yearName} />
      <div className="mt-11">
        <Records label="Fees" title="The fees themselves" none="No fees yet. Add the first one, such as Tuition." onOpen={() => act.setProblem(null)}
          columns={[{ label: "Fee", width: "38%" }, { label: "Charged" }, { label: "Tuition", align: "center" }, { label: "In use", align: "center" }]}
          rows={heads.map((h) => ({ id: h.id, name: h.name, cells: [h.name, HOW[h.charge], h.is_tuition && <State key="t" kind="ok" word="Tuition fee" />, h.is_active ? <State key="u" kind="ok" word="In use" /> : "Off"], body: <Fee key={h.name} h={h} act={act} /> }))} />
      </div>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function NewFee({ act }: { act: Act }) {
  const close = useClosePanel();
  const [name, setName] = useState("");
  return (
    <PanelForm act={act} save="Add the fee" ready={!!name.trim()} onSave={() => act.run(() => saveFeeHead({ name, isActive: true }), close, `${name.trim()} added. Now fill in the amount for each class.`)}>
      <Field label="Name" htmlFor="fee-name"><Input id="fee-name" required maxLength={60} placeholder="Library" value={name} onChange={(e) => setName(e.target.value)} /></Field>
    </PanelForm>
  );
}

function Fee({ h, act }: { h: FeeHead; act: Act }) {
  const [name, setName] = useState(h.name);
  const options = (patch: Partial<Pick<FeeHead, "charge" | "is_tuition">>) => saveFeeHeadOptions({ id: h.id, charge: patch.charge ?? h.charge, isTuition: patch.is_tuition ?? h.is_tuition });
  return (
    <div className="space-y-7">
      <PanelForm act={act} save="Save" ready={!!name.trim() && name !== h.name} onSave={() => act.run(() => saveFeeHead({ id: h.id, name, isActive: h.is_active }), undefined, "Saved")}>
        <Field label="Name" htmlFor="fee-name"><Input id="fee-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </PanelForm>
      {h.is_active && (
        <div>
          <p className="kc-label mb-2 font-semibold">Charged</p>
          <Choices label="Charged" value={h.charge} disabled={act.pending} onChange={([v]) => act.run(() => options({ charge: v as FeeHead["charge"] }), undefined, "Saved")} options={[{ value: "split", label: HOW.split }, { value: "once", label: HOW.once }]} />
          <p className="kc-hint">{h.charge === "once" ? "The whole amount is in the first instalment." : "Each instalment takes its share."}</p>
        </div>
      )}
      <div className="grid gap-2">
        {h.is_active && <SettingRow label="This is a tuition fee" help="Tuition is listed on its own on the yearly certificate for income tax."><LiveSwitch checked={h.is_tuition} label={`${h.name} is a tuition fee`} save={(on) => options({ is_tuition: on })} /></SettingRow>}
        <SettingRow label="In use"><LiveSwitch checked={h.is_active} label={`${h.name} is in use`} save={(on) => saveFeeHead({ id: h.id, name: h.name, isActive: on })}
          askOff={{ title: `Stop charging ${h.name}?`, text: "New bills leave it out for every class. Bills already made keep it.", confirm: "Turn off" }} /></SettingRow>
      </div>
    </div>
  );
}

function Amounts({ classes, heads, saved, yearName }: { classes: { id: number; name: string }[]; heads: FeeHead[]; saved: Record<string, string>; yearName: string }) {
  const act = useAct();
  const [values, setValues] = useState<Record<string, string>>({});
  const valueOf = (k: string) => values[k] ?? saved[k] ?? "";
  const changed = Object.keys(values).filter((k) => (values[k].trim() || "0") !== (saved[k] ?? "0"));
  // a new year starts empty: put last year's amounts in the boxes, to check and change before saving
  const fill = () => act.make(async () => {
    const r = await lastYearFeeAmounts();
    if (!r.ok) return r.error;
    const shown = new Set(classes.flatMap((c) => heads.map((h) => `${c.id}:${h.id}`)));
    const next: Record<string, string> = {};
    for (const x of r.rows) { const k = `${x.classId}:${x.headId}`; if (shown.has(k) && String(x.amount) !== (saved[k] ?? "")) next[k] = String(x.amount); }
    setValues((v) => ({ ...v, ...next }));
    const n = Object.keys(next).length;
    act.setSaid({ ok: true, text: n ? `${n} ${n === 1 ? "amount" : "amounts"} filled in from ${r.yearName}. Change the ones that went up, then save.` : `The amounts are already those of ${r.yearName}.` });
  });
  const save = () => {
    const entries = changed.map((k) => { const [classId, headId] = k.split(":").map(Number); return { classId, headId, amount: Number(values[k].trim() || "0") }; });
    if (entries.some((e) => !Number.isFinite(e.amount) || e.amount < 0)) { act.setProblem("Enter each amount as a number, zero or more."); return; }
    act.run(() => saveFeeStructure(entries), () => setValues({}), "Saved");
  };
  if (!heads.length || !classes.length) return <None art="no-students">{classes.length ? "Add a fee first. The amount for each class goes here." : "No classes yet. Add them under Classes and subjects."}</None>;
  return (
    <section aria-label={`Amounts for ${yearName}`}>
      <div className="mb-3 flex min-h-11 flex-wrap items-center gap-3"><h2 className="t-h2 mr-auto text-ink-900">What each class pays in {yearName}, in ₹</h2><Btn disabled={act.pending} onClick={fill}>Fill from last year</Btn></div>
      <div className="overflow-x-auto">
        <table className="kc-table w-full text-left">
          <thead><tr><th scope="col">Class</th>{heads.map((h) => <th key={h.id} scope="col" className="text-right">{h.name}</th>)}<th scope="col" className="text-right">Total</th></tr></thead>
          <tbody>{classes.map((c) => (
            <tr key={c.id}><th scope="row" className="whitespace-nowrap">{c.name}</th>
              {heads.map((h) => { const k = `${c.id}:${h.id}`; return <td key={h.id} className="text-right"><Input className="ml-auto h-9 w-28! text-right tabular" type="number" min={0} step="0.01" inputMode="decimal" placeholder="0" aria-label={`${h.name} for class ${c.name}`} value={valueOf(k)} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} /></td>; })}
              <td className="whitespace-nowrap text-right font-semibold tabular">{fmtMoney(heads.reduce((n, h) => n + (Number(valueOf(`${c.id}:${h.id}`)) || 0), 0))}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <SaveBar changed={changed.length > 0} act={act} words={`${changed.length} ${changed.length === 1 ? "amount" : "amounts"} not saved`} onUndo={() => setValues({})} onSave={save} />
      <Notice said={act.said} onClose={act.hush} />
    </section>
  );
}
