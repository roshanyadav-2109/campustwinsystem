"use client";
// Attendance rules (colleges and universities): when a day locks, how much attendance is needed, who approves a request, and, for the
// examinations department, the rule of each subject. The holds on results are one switch, saved at once; the rest has one Save.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Choices, Icon, Radio } from "@/ui/kit";
import { Records } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import type { SubjectRule } from "@/components/courses/attendance-parts";
import { FormGroup, LiveSwitch, PanelForm, SaveBar, SettingRow, SettingsHead, useDraft, Views, Whole } from "./kit";
import { saveAttendanceRules, saveCondonationFee } from "@/app/dashboard/relaxations/actions";
import { setSubjectAttendance } from "@/app/dashboard/lectures/actions";

type Rules = { mode: string; days: string; minimum: string; floor: string; holdFees: boolean; cutoff: string; chain: Record<string, string[]> };
type Act = ReturnType<typeof useAct>;
const MODES: [string, string, string][] = [
  ["daily", "A few days after each class", "Teachers can correct a day for a few days, then it locks."],
  ["cutoff", "On one date before the exams", "Everything up to that date is frozen."],
  ["both", "Both", "Each day locks after a few days, and everything is frozen on the date."],
  ["none", "Never", ""],
];
const TYPES: [string, string][] = [["advisor", "Class teacher"], ["hod", "Head of Department"], ["dean", "Dean"], ["office", "Office"], ["exams", "Examinations head"], ["head", "Principal / head"]];
const KINDS: [string, string][] = [["attendance", "Short attendance"], ["fees", "More time to pay fees"], ["unlock", "Opening a locked day"]];
const PART: Record<string, string> = { theory: "Theory", practical: "Practical", tutorial: "Tutorial" };

export function AttendanceRulesPage({ initial, canEdit, hasSemester, labels, condonationFee, subjects }: {
  initial: Rules; canEdit: boolean; hasSemester: boolean; labels: Record<string, string | null>; condonationFee: number | null; /** only for the examinations department */ subjects: SubjectRule[] | null;
}) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="Attendance lock and holds" />
      <Views label="Attendance rules" items={[
        { id: "rules", label: "For everyone", body: <Everyone act={act} {...{ initial, canEdit, hasSemester, labels, condonationFee }} /> },
        ...(subjects?.length ? [{ id: "subjects", label: "For one subject", body: <Subjects act={act} subjects={subjects} minimum={initial.minimum} /> }] : []),
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Everyone({ act, initial, canEdit, hasSemester, labels, condonationFee }: { act: Act; initial: Rules; canEdit: boolean; hasSemester: boolean; labels: Record<string, string | null>; condonationFee: number | null }) {
  const { holdFees, ...rest } = initial;
  const feeNow = condonationFee == null ? "" : String(Number(condonationFee));
  const draft = useDraft({ ...rest, chain: { attendance: ["advisor", "head"], fees: ["office"], unlock: ["head"], ...initial.chain } as Record<string, string[]>, fee: feeNow });
  const router = useRouter();
  const v = draft.value, off = !canEdit;
  const set = (patch: Partial<typeof v>) => draft.set({ ...v, ...patch });
  const daily = v.mode === "daily" || v.mode === "both", cut = v.mode === "cutoff" || v.mode === "both";
  const rulesOf = ({ mode, days, minimum, floor, cutoff, chain }: typeof v) => ({ mode, days, minimum, floor, cutoff, chain });
  const save = async () => {
    if (JSON.stringify(rulesOf(v)) !== JSON.stringify(rulesOf(draft.base))) {
      const r = await saveAttendanceRules({ ...rulesOf(v), holdFees });
      if (!r.ok) return r;
      if (v.fee === draft.base.fee) return r;
      const f = await saveCondonationFee(v.fee);
      if (!f.ok) router.refresh(); // the rules are saved, the fee is not: read again, so only the fee is still to save
      return f.ok ? f : { ok: false, error: `The rules are saved, the fee is not. ${f.error}` };
    }
    return saveCondonationFee(v.fee);
  };
  return (
    <>
      <FormGroup title="When a day locks">
        <Whole>
          <div role="radiogroup" aria-label="When a day locks">
            {MODES.map(([k, l, help]) => <Radio key={k} className="flex w-full" name="att-mode" value={k} label={l} help={help || undefined} disabled={off} checked={v.mode === k} onChange={() => set({ mode: k })} />)}
          </div>
        </Whole>
        {daily && <Field label="Days a teacher can still correct" htmlFor="att-days"><Input id="att-days" required inputMode="numeric" disabled={off} value={v.days} onChange={(e) => set({ days: e.target.value })} /></Field>}
        {cut && <Field label="Last date for this semester" htmlFor="att-cut" hint={hasSemester ? "Hall tickets and results use the attendance up to this date." : "First set the current semester under Programmes and courses."}>
          <Input id="att-cut" required type="date" disabled={off || !hasSemester} value={v.cutoff} onChange={(e) => set({ cutoff: e.target.value })} /></Field>}
        {v.mode !== "none" && <Whole><p>A locked day opens only when a request is approved. Every change is recorded.</p></Whole>}
      </FormGroup>
      <FormGroup title="How much is needed">
        <Field label="Minimum attendance, %" htmlFor="att-min" hint="Below it, the hall ticket and results are held until someone approves."><Input id="att-min" required data-twin="att-minimum" inputMode="decimal" disabled={off} value={v.minimum} onChange={(e) => set({ minimum: e.target.value })} /></Field>
        <Field label="Nobody can approve below, %" htmlFor="att-floor" hint="Leave empty for no limit."><Input id="att-floor" inputMode="decimal" disabled={off} value={v.floor} onChange={(e) => set({ floor: e.target.value })} /></Field>
        <Field label="Fee when short attendance is approved, ₹" htmlFor="att-fee" hint="Leave empty for no fee."><Input id="att-fee" inputMode="decimal" disabled={off} value={v.fee} onChange={(e) => set({ fee: e.target.value })} /></Field>
      </FormGroup>
      <FormGroup title="Fees not paid">
        <Whole>
          <SettingRow label="Hold back results while fees are overdue" help="Paying, or more time that was approved, releases them. For hall tickets this is set with each exam timetable.">
            <LiveSwitch checked={holdFees} disabled={off} label="Hold back results while fees are overdue" save={(on) => saveAttendanceRules({ ...rulesOf(draft.base), holdFees: on })} />
          </SettingRow>
        </Whole>
      </FormGroup>
      <FormGroup title="Who approves, one after the other">
        {KINDS.map(([k, l]) => <Whole key={k}><Steps label={l} labels={labels} disabled={off} value={v.chain[k] ?? ["head"]} onChange={(list) => set({ chain: { ...v.chain, [k]: list } })} /></Whole>)}
        <Whole><p>The principal can approve at any step.</p></Whole>
      </FormGroup>
      {canEdit && <SaveBar changed={draft.changed} act={act} twin="att-save" onUndo={draft.undo} onSave={() => act.run(save, draft.keep, "Saved")} />}
    </>
  );
}

function Steps({ value, onChange, disabled, label, labels }: { value: string[]; onChange: (v: string[]) => void; disabled: boolean; label: string; labels: Record<string, string | null> }) {
  return (
    <fieldset>
      <legend className="kc-label mb-2 font-semibold">{label}</legend>
      <ol className="flex flex-wrap items-center gap-2">
        {value.map((t, i) => (
          <li key={i} className="flex items-center gap-2">
            {i > 0 && <Icon name="arrow-right" size={16} />}
            <Select className="w-52!" aria-label={`${label}, step ${i + 1}`} disabled={disabled} value={t} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))}>
              {TYPES.map(([k, l]) => <option key={k} value={k}>{labels[k] ?? l}</option>)}
            </Select>
            {!disabled && value.length > 1 && <button type="button" className="ct-icon-btn" aria-label={`Remove step ${i + 1} from ${label}`} title="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>}
          </li>
        ))}
        {!disabled && value.length < 5 && <li><Btn kind="quiet" size={28} icon="plus" onClick={() => onChange([...value, "head"])}>Add a step</Btn></li>}
      </ol>
    </fieldset>
  );
}

function Subjects({ act, subjects, minimum }: { act: Act; subjects: SubjectRule[]; minimum: string }) {
  return (
    <Records label="Attendance rule of each subject" search="Subject" onOpen={() => act.setProblem(null)}
      filters={[{ key: "own", label: "Rule", options: [{ value: "", label: "All" }, { value: "own", label: "Its own" }, { value: "same", label: "Same as everyone" }] }]}
      columns={[{ label: "Subject", width: "44%" }, { label: "Minimum", align: "right" }, { label: "Theory and practical" }]}
      rows={subjects.map((s) => ({
        id: s.id, name: s.name, tags: { own: s.minimum != null || (s.parts.length > 1 && s.count === "separately") ? "own" : "same" },
        cells: [s.name, `${s.minimum == null ? minimum : Number(s.minimum)}%`, s.parts.length > 1 ? (s.count === "separately" ? "Each on its own" : "Together") : ""],
        body: <SubjectForm key={`${s.count}:${s.minimum}:${JSON.stringify(s.partMin)}`} act={act} s={s} minimum={minimum} />,
      }))} />
  );
}

function SubjectForm({ act, s, minimum }: { act: Act; s: SubjectRule; minimum: string }) {
  const [count, setCount] = useState(s.count);
  const [min, setMin] = useState(s.minimum == null ? "" : String(Number(s.minimum)));
  const [parts, setParts] = useState<Record<string, string>>(Object.fromEntries(Object.entries(s.partMin ?? {}).map(([k, v]) => [k, String(v)])));
  const multi = s.parts.length > 1, apart = multi && count === "separately";
  const save = () => act.run(async () => {
    const own = count === "separately" ? Object.fromEntries(Object.entries(parts).filter(([k, v]) => s.parts.includes(k) && v.trim() !== "").map(([k, v]) => [k, Number(v)])) : {};
    const r = await setSubjectAttendance(s.id, multi ? count : "together", min.trim() === "" ? null : Number(min), own, true);
    return r.ok ? { ok: true, message: `${s.name} saved` } : r;
  });
  return (
    <PanelForm act={act} save="Save" onSave={save}>
      <Field label="Minimum attendance, %" htmlFor="sub-min" hint={`Leave empty for the usual ${minimum}%.`}><Input id="sub-min" inputMode="decimal" placeholder={minimum} value={min} onChange={(e) => setMin(e.target.value)} /></Field>
      {multi && <div><p className="kc-label mb-2 font-semibold">Theory and practical</p><Choices label="Theory and practical" value={count} onChange={([v]) => setCount(v)} options={[{ value: "together", label: "Count together" }, { value: "separately", label: "Each on its own" }]} /></div>}
      {apart && <div className="grid grid-cols-2 gap-3">{s.parts.map((p) => <Field key={p} label={`${PART[p] ?? p}, %`} htmlFor={`sub-${p}`}><Input id={`sub-${p}`} inputMode="decimal" placeholder={min || minimum} value={parts[p] ?? ""} onChange={(e) => setParts({ ...parts, [p]: e.target.value })} /></Field>)}</div>}
      <p>Only the examinations department can change this rule afterwards.</p>
    </PanelForm>
  );
}
