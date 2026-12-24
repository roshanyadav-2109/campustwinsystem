"use client";
// Files and storage: what can be attached to homework, how long files are kept, which ones go next, and which are kept from that.
// Files are always kept in CampusTwin storage, separate for each institution (owner, 13 Dec 2026).
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { ConfirmDialog, FileName, Icon } from "@/ui/kit";
import { Facts, None, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { saveFilePolicy } from "@/app/dashboard/settings/files/actions";
import { saveRetention, keepFiles, releaseHold } from "@/app/dashboard/settings/files/retention-actions";
import { KINDS, KIND_LABEL, type Kind } from "@/lib/files/kinds";
import type { DueFile, Hold, Retention, RetentionMode } from "@/lib/files/retention";
import { FormGroup, LiveSwitch, Problem, SaveBar, SettingRow, SettingRows, SettingsHead, useDraft, Views, Whole } from "./kit";

type Policy = { kinds: Record<Kind, { on: boolean; mb: number }>; max_files: number; teacher_files: boolean; student_files: boolean };
type Act = ReturnType<typeof useAct>;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (ymd: string) => { const [y, m, d] = ymd.slice(0, 10).split("-").map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const size = (b: number | null) => (b == null ? "" : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

export function FilesPage({ policy, canRules, retention, holds, due, canStorage }: { policy: Policy | null; canRules: boolean; retention: Retention | null; holds: Hold[]; due: DueFile[]; canStorage: boolean }) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="Files and storage" />
      <Views label="Files and storage" items={[
        { id: "kinds", label: "What can be attached", body: policy ? <Allowed act={act} policy={policy} canEdit={canRules} /> : <None>File settings are not available.</None> },
        ...(retention ? [{ id: "keep", label: "How long files are kept", body: <Keep act={act} r={retention} canEdit={canStorage} /> }] : []),
        ...(retention && due.length ? [{ id: "due", label: `Deleted soon, ${due.length}`, body: <Due act={act} due={due} canEdit={canStorage} /> }] : []),
        ...(retention && holds.length ? [{ id: "kept", label: "Never deleted", body: <Kept act={act} holds={holds} canEdit={canStorage} /> }] : []),
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Allowed({ act, policy, canEdit }: { act: Act; policy: Policy; canEdit: boolean }) {
  const draft = useDraft({ maxFiles: String(policy.max_files), kinds: Object.fromEntries(KINDS.map((k) => [k, { on: policy.kinds[k]?.on ?? false, mb: String(policy.kinds[k]?.mb ?? 25) }])) as Record<Kind, { on: boolean; mb: string }> });
  const send = (v: typeof draft.value, who: { teacher: boolean; student: boolean }) => saveFilePolicy({ maxFiles: Number(v.maxFiles), teacherFiles: who.teacher, studentFiles: who.student, kinds: Object.fromEntries(KINDS.map((k) => [k, { on: v.kinds[k].on, mb: Number(v.kinds[k].mb) }])) });
  const now = { teacher: policy.teacher_files, student: policy.student_files }, v = draft.value;
  const kind = (k: Kind, patch: Partial<{ on: boolean; mb: string }>) => draft.set({ ...v, kinds: { ...v.kinds, [k]: { ...v.kinds[k], ...patch } } });
  return (
    <>
      <SettingRows label="Who can attach files">
        <SettingRow label="Teachers attach files to homework"><LiveSwitch checked={now.teacher} disabled={!canEdit} label="Teachers attach files to homework" save={(on) => send(draft.base, { ...now, teacher: on })}
          askOff={{ title: "Stop files from teachers?", text: "Teachers can then set homework only in words.", confirm: "Turn off" }} /></SettingRow>
        <SettingRow label="Students and parents attach files when they hand in"><LiveSwitch checked={now.student} disabled={!canEdit} label="Students and parents attach files when they hand in" save={(on) => send(draft.base, { ...now, student: on })}
          askOff={{ title: "Stop files from students and parents?", text: "They can then no longer hand in a photo or a document.", confirm: "Turn off" }} /></SettingRow>
      </SettingRows>
      <div className="lg:max-w-[760px]">
        <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="t-h2 mr-auto text-ink-900">Kinds of file</h2>
          <label className="flex items-center gap-3">Files in one hand-in, at most<Input required type="number" min={1} max={20} className="h-9 w-20!" value={v.maxFiles} disabled={!canEdit} onChange={(e) => draft.set({ ...v, maxFiles: e.target.value })} /></label></div>
        <table className="kc-table w-full text-left">
          <thead><tr><th scope="col">Kind</th><th scope="col" className="text-center">Allowed</th><th scope="col" className="text-right">Largest size, MB</th></tr></thead>
          <tbody>{KINDS.map((k) => (
            <tr key={k}><th scope="row">{KIND_LABEL[k]}{k === "video" && <small className="block font-normal">They take a lot of the storage you pay for.</small>}</th>
              <td className="text-center"><input type="checkbox" aria-label={`${KIND_LABEL[k]} are allowed`} checked={v.kinds[k].on} disabled={!canEdit} onChange={(e) => kind(k, { on: e.target.checked })} /></td>
              <td>{v.kinds[k].on && <Input required type="number" min={1} max={2048} className="ml-auto h-9 w-24! text-right tabular" aria-label={`Largest size of ${KIND_LABEL[k]}, in MB`} value={v.kinds[k].mb} disabled={!canEdit} onChange={(e) => kind(k, { mb: e.target.value })} />}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(() => send(v, now), draft.keep, "Saved")} />
    </>
  );
}

const modes = (higherEd: boolean, student: boolean): { v: RetentionMode; label: string }[] => [
  { v: "forever", label: "For ever" }, { v: "days", label: "Until some days after the last day of the homework" },
  ...(higherEd ? [{ v: "semester_end" as const, label: "Until the semester ends" }] : []),
  { v: "session_end", label: higherEd ? "Until the academic year ends" : "Until the academic session ends" },
  ...(student ? [{ v: "student_left" as const, label: "Until the student leaves or graduates" }] : []),
];
const daysLabel = (m: RetentionMode) => (m === "days" ? "Days after the last day" : m === "student_left" ? "Days after leaving" : "Extra days after that");

function Keep({ act, r, canEdit }: { act: Act; r: Retention; canEdit: boolean }) {
  const draft = useDraft({ teacher: { mode: r.teacher_mode, days: String(r.teacher_days) }, student: { mode: r.student_mode, days: String(r.student_days) } });
  const v = draft.value;
  const rule = (who: "teacher" | "student", title: string) => (
    <FormGroup title={title}>
      <Field label="Kept" htmlFor={`keep-${who}`}><Select id={`keep-${who}`} disabled={!canEdit} value={v[who].mode} onChange={(e) => { const mode = e.target.value as RetentionMode; draft.set({ ...v, [who]: { mode, days: mode === "days" && Number(v[who].days) < 1 ? "90" : v[who].days } }); }}>{modes(r.higher_ed, who === "student").map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</Select></Field>
      {v[who].mode !== "forever" && <Field label={daysLabel(v[who].mode)} htmlFor={`days-${who}`}><Input id={`days-${who}`} type="number" min={v[who].mode === "days" ? 1 : 0} max={3650} disabled={!canEdit} value={v[who].days} onChange={(e) => draft.set({ ...v, [who]: { ...v[who], days: e.target.value } })} /></Field>}
    </FormGroup>
  );
  return (
    <>
      {rule("teacher", "Teachers' files")}
      {rule("student", "Files handed in")}
      <FormGroup title="Before a file goes"><Whole><p>The principal and the office are told 14 days ahead, and can download the files or keep them. Only the file goes. Marks, remarks and who handed in what, and when, all stay.</p></Whole></FormGroup>
      <SaveBar changed={draft.changed} act={act} onUndo={draft.undo} onSave={() => act.run(() => saveRetention({ teacherMode: v.teacher.mode, teacherDays: Number(v.teacher.days) || 0, studentMode: v.student.mode, studentDays: Number(v.student.days) || 0 }), draft.keep, "Saved. No file is deleted without 14 days' notice to the principal and the office.")} />
    </>
  );
}

function Due({ act, due, canEdit }: { act: Act; due: DueFile[]; canEdit: boolean }) {
  const dates = [...new Set(due.map((f) => f.delete_after))];
  return (
    <Records label="Files that will be deleted" search="File, homework or student" onOpen={() => act.setProblem(null)}
      filters={dates.length > 1 ? [{ key: "on", label: "Deleted on", options: [{ value: "", label: "Any day" }, ...dates.map((d) => ({ value: d, label: day(d) }))] }] : []}
      columns={[{ label: "Deleted on" }, { label: "File", width: "28%" }, { label: "Homework" }, { label: "Class", wide: true }, { label: "From" }, { label: "Size", align: "right", wide: true }]}
      rows={due.map((f) => ({
        id: f.id, name: f.name, find: `${f.homework} ${f.student ?? ""} ${f.class_section ?? ""}`, tags: { on: f.delete_after },
        cells: [day(f.delete_after), <FileName key="f" name={f.name} />, f.homework, f.class_section, f.student ?? "The teacher", size(f.size)],
        body: <DueFilePanel f={f} act={act} canEdit={canEdit} />,
      }))} />
  );
}
function DueFilePanel({ f, act, canEdit }: { f: DueFile; act: Act; canEdit: boolean }) {
  const close = useClosePanel();
  return (
    <div className="space-y-6">
      <Facts facts={[["Deleted on", day(f.delete_after)], ["Homework", f.homework], ["Class", f.class_section], ["From", f.student ?? "The teacher"], ["Size", size(f.size)]]} />
      <a className="kc-btn kc-btn-subtle kc-btn-md" href={`/api/files/homework/${f.id}?download=1`}><Icon name="download-simple" size={18} />Download</a>
      {canEdit && (
        <div className="grid justify-items-start gap-2">
          <Btn disabled={act.pending} onClick={() => act.run(() => keepFiles({ homeworkId: f.homework_id }), close, "Every file of this homework is kept")}>Keep every file of this homework</Btn>
          {f.student_id != null && <Btn disabled={act.pending} onClick={() => act.run(() => keepFiles({ studentId: f.student_id }), close, `Every file of ${f.student ?? "this student"} is kept`)}>Keep every file of {f.student ?? "this student"}</Btn>}
        </div>
      )}
      <Problem act={act} />
    </div>
  );
}

function Kept({ act, holds, canEdit }: { act: Act; holds: Hold[]; canEdit: boolean }) {
  const [asking, setAsking] = useState<Hold | null>(null);
  return (
    <>
      <Records label="Never deleted" onOpen={() => act.setProblem(null)}
        columns={[{ label: "Kept", width: "44%" }, { label: "Why" }, { label: "Since" }]}
        rows={holds.map((h) => ({ id: h.id, name: h.label, cells: [h.label, h.reason, day(h.created_at)], body: <Facts facts={[["Why", h.reason], ["Since", day(h.created_at)]]} />, foot: canEdit && <Btn kind="danger" onClick={() => setAsking(h)}>Stop keeping</Btn> }))} />
      <ConfirmDialog open={!!asking} onClose={() => { act.setProblem(null); setAsking(null); }} title={`Stop keeping ${asking?.label ?? ""}?`} confirm="Stop keeping" keep="Keep them" busy={act.pending} error={act.problem}
        onConfirm={() => asking && act.run(() => releaseHold(asking.id), () => setAsking(null), "The usual rule applies to these files again")}>These files are then deleted like the others, after 14 days&apos; notice.</ConfirmDialog>
    </>
  );
}
