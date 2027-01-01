"use client";
// Evaluation and grading (colleges and universities). Four parts: what counts and which grade it gives, which programme uses which
// scheme, checking again and its fees, and who runs the exams (0942: it decides which exam screens show and stops us publishing results
// the university publishes).
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { ConfirmDialog, Icon, Radio } from "@/ui/kit";
import { None } from "@/components/student/record-list";
import { Line, Notice, useAct } from "@/components/student/records";
import { createStandardScheme, saveScheme, setRelative, assignScheme, saveExamRules, setExamMode, setProgrammeExamsByUniversity } from "@/app/dashboard/settings/evaluation/actions";
import { setOwnTeacherEvaluation, setPhotocopyFee } from "@/app/dashboard/exam-cell/actions";
import { FormGroup, LiveSwitch, Problem, SaveBar, SettingRow, SettingRows, SettingsHead, useDraft, Views, Whole } from "./kit";

export type SchemeRow = { id: number; name: string; pass_percent: number; ese_min_percent: number | null; grace_per_course?: number | null; grace_total?: number | null; supp_max_point?: number | null; relative_since?: string | null;
  components: { id: number; part: string; name: string; rule: string; best_n: number | null; weight: number }[];
  grades: { min_percent: number; grade: string; point: number }[] };
export type Mode = "own" | "university" | "mixed";
export type ExamRuleRow = { reval_fee: number | null; retotal_fee: number | null; reval_window_days: number; cgpa_pct_multiplier: number | null; cgpa_pct_offset: number; allow_own_teacher_evaluation?: boolean; photocopy_fee?: number | null };
type Programme = { id: number; code: string; name: string; eval_scheme_id: number | null };
type Act = ReturnType<typeof useAct>;

const RULE: Record<string, string> = { sum: "Added together", average: "Average of the tests", best: "Best of the tests" };
const PART: Record<string, string> = { cia: "Internal (CIA)", ese: "End-semester (ESE)" };
const str = (v: number | null | undefined) => (v == null ? "" : String(Number(v)));

export function EvaluationPage({ schemes, programmes, canEdit, rules, exams }: {
  schemes: SchemeRow[]; programmes: Programme[]; canEdit: boolean; rules: ExamRuleRow | null; exams: { mode: Mode; university: number[]; canEdit: boolean } | null;
}) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="Evaluation and grading" />
      <Views label="Evaluation and grading" items={[
        { id: "marks", label: "Marks and grades", body: schemes.length > 0 ? <div className="space-y-12">{schemes.map((s) => <Scheme key={s.id} s={s} act={act} canEdit={canEdit} />)}</div> : (
          <>
            <None>Nothing is set yet. The usual start is internal 40, end-semester 60 and the UGC 10-point grades.</None>
            {canEdit && <Btn className="mt-4" kind="primary" disabled={act.pending} onClick={() => act.run(() => createStandardScheme())}>{act.pending ? "Creating" : "Start with the usual one"}</Btn>}
            <Problem act={act} className="mt-3" />
          </>
        ) },
        ...(schemes.length > 0 ? [{ id: "programmes", label: "Which programme uses which", body: <Uses act={act} schemes={schemes} programmes={programmes} canEdit={canEdit} /> }] : []),
        { id: "again", label: "Checking again and fees", body: <Again act={act} rules={rules} canEdit={canEdit} /> },
        ...(exams ? [{ id: "who", label: "Who runs our exams", body: <Who act={act} {...exams} programmes={programmes} /> }] : []),
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Scheme({ s, act: page, canEdit }: { s: SchemeRow; act: Act; canEdit: boolean }) {
  const act = useAct();
  const draft = useDraft({ passPercent: str(s.pass_percent), eseMin: str(s.ese_min_percent), weights: Object.fromEntries(s.components.map((c) => [c.id, str(c.weight)])) as Record<number, string>,
    gracePer: str(s.grace_per_course), graceTotal: str(s.grace_total), suppCap: str(s.supp_max_point) });
  const v = draft.value;
  const set = (patch: Partial<typeof v>) => draft.set({ ...v, ...patch });
  const total = Object.values(v.weights).reduce((a, b) => a + (Number(b) || 0), 0);
  const field = (k: "passPercent" | "eseMin" | "gracePer" | "graceTotal" | "suppCap", label: string, required?: boolean, hint?: string) => (
    <Field label={label} htmlFor={`sc-${s.id}-${k}`} hint={hint}><Input id={`sc-${s.id}-${k}`} required={required} inputMode="decimal" disabled={!canEdit} value={v[k]} onChange={(e) => set({ [k]: e.target.value })} /></Field>
  );
  return (
    <section aria-label={s.name}>
      <h2 className="t-h2 mb-4 text-ink-900">{s.name}</h2>
      <div className="mb-8 grid items-start gap-9 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="overflow-x-auto">
          <table className="kc-table w-full text-left" aria-label="What counts">
            <thead><tr><th scope="col">What counts</th><th scope="col">Part</th><th scope="col">More than one test</th><th scope="col" className="text-right">Marks</th></tr></thead>
            <tbody>
              {s.components.map((c) => (
                <tr key={c.id}><th scope="row">{c.name}</th><td>{PART[c.part] ?? c.part.toUpperCase()}</td><td>{RULE[c.rule] ?? c.rule}{c.best_n ? `, ${c.best_n}` : ""}</td>
                  <td className="text-right tabular">{canEdit ? <Input className="ml-auto h-9 w-20! text-right" inputMode="decimal" aria-label={`Marks for ${c.name}`} value={v.weights[c.id]} onChange={(e) => set({ weights: { ...v.weights, [c.id]: e.target.value } })} /> : Number(c.weight)}</td></tr>
              ))}
              <tr><th scope="row">Total</th><td /><td /><td className="text-right font-semibold tabular"><span className={canEdit ? "pr-3.5" : ""}>{total}</span></td></tr>
            </tbody>
          </table>
        </div>
        {s.grades.length > 0 && (
          <table className="kc-table w-full text-left" aria-label="Grades">
            <thead><tr><th scope="col">Grade</th><th scope="col" className="text-right">From</th><th scope="col" className="text-right">Grade point</th></tr></thead>
            <tbody>{s.grades.map((g) => <tr key={g.grade}><th scope="row">{g.grade}</th><td className="text-right tabular">{Number(g.min_percent)}%</td><td className="text-right tabular">{Number(g.point)}</td></tr>)}</tbody>
          </table>
        )}
      </div>
      <SettingRows title="How grades are given">
        <SettingRow label="By the spread of the class" help="The Controller of Examinations fixes the marks for each grade, course by course, in Results. The pass mark stays the same.">
          <LiveSwitch checked={!!s.relative_since} disabled={!canEdit} label={`Grades by the spread of the class in ${s.name}`} save={(on) => setRelative(s.id, on)}
            askOff={{ title: "Go back to fixed grades?", text: "Courses not published yet get the grades in the table above. Published results stay as they are.", confirm: "Go back" }} />
        </SettingRow>
      </SettingRows>
      <FormGroup title="To pass">
        {field("passPercent", "Pass mark overall, %", true)}
        {field("eseMin", "Least in the end-semester exam, %")}
      </FormGroup>
      <FormGroup title="Grace and second tries">
        {field("gracePer", "Grace marks in one course")}
        {field("graceTotal", "Grace marks in a semester")}
        {field("suppCap", "Best grade point after a supplementary", false, "Leave empty for no limit.")}
      </FormGroup>
      {canEdit && <SaveBar changed={draft.changed} act={act} words={`${s.name} is not saved`} onUndo={draft.undo} onSave={() => act.run(async () => { const r = await saveScheme(s.id, v); if (r.ok) page.setSaid({ ok: true, text: `${s.name} saved` }); return r; }, draft.keep)} />}
    </section>
  );
}

function Uses({ act, schemes, programmes, canEdit }: { act: Act; schemes: SchemeRow[]; programmes: Programme[]; canEdit: boolean }) {
  if (!programmes.length) return <None>No programmes yet. Add them under Programmes and courses.</None>;
  return (
    <>
      <Problem act={act} className="mb-4" />
      <div className="overflow-x-auto">
        <table className="kc-table w-full text-left" aria-label="Which programme uses which scheme">
          <thead><tr><th scope="col">Programme</th><th scope="col">Code</th><th scope="col">Marks and grades from</th></tr></thead>
          <tbody>{programmes.map((p) => (
            <tr key={p.id}><th scope="row">{p.name}</th><td>{p.code}</td>
              <td><Select className="h-9 w-full! max-w-[320px]" aria-label={`Marks and grades for ${p.name}`} disabled={!canEdit || act.pending} value={p.eval_scheme_id ?? ""} onChange={(e) => act.run(() => assignScheme(p.id, e.target.value ? Number(e.target.value) : null), undefined, "Saved")}>
                <option value="">None yet</option>{schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

function Again({ act, rules, canEdit }: { act: Act; rules: ExamRuleRow | null; canEdit: boolean }) {
  const draft = useDraft({ revalFee: str(rules?.reval_fee), retotalFee: str(rules?.retotal_fee), windowDays: String(rules?.reval_window_days ?? 15), pctMultiplier: str(rules?.cgpa_pct_multiplier), pctOffset: str(rules?.cgpa_pct_offset ?? 0), photocopy: str(rules?.photocopy_fee) });
  const v = draft.value;
  const field = (k: keyof typeof v, label: string, hint?: string, required?: boolean) => (
    <Field label={label} htmlFor={`er-${k}`} hint={hint}><Input id={`er-${k}`} required={required} inputMode="decimal" disabled={!canEdit} value={v[k]} onChange={(e) => draft.set({ ...v, [k]: e.target.value })} /></Field>
  );
  const save = async () => {
    const { photocopy, ...now } = v, { photocopy: feeWas, ...was } = draft.base;
    if (JSON.stringify(now) !== JSON.stringify(was)) { const r = await saveExamRules(now); if (!r.ok) return r; }
    if (photocopy !== feeWas) { const r = await setPhotocopyFee(photocopy); if (!r.ok) return { ok: false, error: `Couldn't save the photocopy fee. ${r.error}` }; }
    return { ok: true };
  };
  return (
    <>
      <FormGroup title="After the results">
        {field("windowDays", "Days a student can ask", undefined, true)}
        {field("revalFee", "Fee to value one course again, ₹")}
        {field("retotalFee", "Fee to add up one course again, ₹")}
        {field("photocopy", "Fee for a photocopy of an answer script, ₹")}
      </FormGroup>
      <FormGroup title="CGPA as a percentage">
        {field("pctOffset", "First take away")}
        {field("pctMultiplier", "Then multiply by", "9.5 is usual. Leave empty if you do not turn CGPA into a percentage.")}
        {!!v.pctMultiplier.trim() && Number(v.pctMultiplier) > 0 && <Whole><p>A CGPA of 8 is then {Math.round((8 - (Number(v.pctOffset) || 0)) * Number(v.pctMultiplier) * 100) / 100}%.</p></Whole>}
      </FormGroup>
      <FormGroup title="Valuing scripts">
        <Whole>
          <SettingRow label="Teachers may value scripts of students they teach" help="For subjects with only one teacher. The scripts stay coded.">
            <LiveSwitch checked={!!rules?.allow_own_teacher_evaluation} disabled={!canEdit} label="Teachers may value scripts of students they teach" save={setOwnTeacherEvaluation}
              askOff={{ title: "Stop teachers from valuing their own students?", text: "A subject with only one teacher will then need someone else to value its scripts.", confirm: "Turn off" }} />
          </SettingRow>
        </Whole>
      </FormGroup>
      {canEdit && <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(save, draft.keep, "Saved")} />}
    </>
  );
}

const MODES: { value: Mode; label: string; help: string }[] = [
  { value: "own", label: "We do", help: "Question papers, valuation, results and grade cards are made here." },
  { value: "university", label: "Our university does", help: "For an affiliated college. Internal marks and attendance are here, the university's results are brought in, and it prints the grade cards." },
  { value: "mixed", label: "It depends on the programme", help: "You then choose the programmes whose exams the university runs." },
];
function Who({ act, mode, university, canEdit, programmes }: { act: Act; mode: Mode; university: number[]; canEdit: boolean; programmes: Programme[] }) {
  const [asking, setAsking] = useState<Mode | null>(null);
  const uni = new Set(university), to = MODES.find((m) => m.value === asking);
  return (
    <>
      {!canEdit && <Line>The head, the office or the Controller of Examinations changes this.</Line>}
      <div role="radiogroup" aria-label="Who runs our exams" className="kc-sec mb-9 rounded-[8px] bg-[#f4f4f4] px-5 py-3">
        {MODES.map((m) => <Radio key={m.value} className="flex w-full" name="exam-mode" value={m.value} label={m.label} help={m.help} checked={mode === m.value} disabled={!canEdit || act.pending} onChange={() => { act.setProblem(null); setAsking(m.value); }} />)}
      </div>
      {mode === "mixed" && (
        <SettingRows title="Exams run by the university">
          {programmes.map((p) => <SettingRow key={p.id} label={`${p.name}, ${p.code}`}><LiveSwitch checked={uni.has(p.id)} disabled={!canEdit} label={`The university runs the exams of ${p.name}`} save={(on) => setProgrammeExamsByUniversity(p.id, on)} /></SettingRow>)}
          {!programmes.length && <None>No programmes yet</None>}
        </SettingRows>
      )}
      {mode !== "own" && <p className="flex max-w-[760px] gap-2.5"><span className="mt-0.5 shrink-0"><Icon name="info" size={18} /></span>Where the university runs the exams, question papers, script codes, valuation and publishing are left out, and students are not offered our grade card and transcript. Exporting internal marks, bringing in results and passing on revaluation requests stay.</p>}
      <ConfirmDialog open={!!asking} onClose={() => { act.setProblem(null); setAsking(null); }} title={`Change who runs our exams to “${to?.label ?? ""}”?`} confirm="Change it" busy={act.pending} error={act.problem}
        onConfirm={() => asking && act.run(() => setExamMode(asking), () => setAsking(null))}>
        {asking === "own" ? "The screens for question papers, valuation and publishing appear for the exam cell." : asking === "university" ? "The screens for question papers, valuation and publishing go away, and students are no longer offered our grade card and transcript." : "For the programmes you then choose, question papers, valuation and publishing go away."}
      </ConfirmDialog>
    </>
  );
}
