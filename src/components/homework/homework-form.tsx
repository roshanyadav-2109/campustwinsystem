"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea, Select } from "@/components/ui/field";
import { Dialog } from "@/components/students/student-form";
import { useNavigate } from "@/components/nav-progress";
import { createHomework, updateHomework, deleteHomework } from "@/app/dashboard/homework/actions";
import { uploadFiles, fileProblem, allowedLine, Progress, type ClientFilePolicy } from "@/components/homework/files";
import { KINDS, acceptFor, fmtSize } from "@/lib/files/kinds";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Btn, IconBtn, Note } from "@/ui/parts";
import { ConfirmDialog, FileName, Icon } from "@/ui/kit";

export type FormSection = { id: number; label: string; subjects: { id: number; name: string }[] };

const TITLE_MAX = 120;
const INSTRUCTIONS_MAX = 2000;
const LINK_MAX = 500;

// a date n days after the given ISO date, moved off a Sunday
function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const linkProblem = (v: string) => {
  const s = v.trim();
  return !!s && (!s.startsWith("https://") || s.length > LINK_MAX || /\s/.test(s));
};

// The fields a piece of homework has, shared by "Set homework" and "Edit".
function HomeworkFields({
  title, setTitle, instructions, setInstructions, due, setDue, link, setLink, maxMarks, setMaxMarks, minDue, idPrefix,
}: {
  title: string; setTitle: (v: string) => void;
  instructions: string; setInstructions: (v: string) => void;
  due: string; setDue: (v: string) => void;
  link: string; setLink: (v: string) => void;
  maxMarks: string; setMaxMarks: (v: string) => void;
  minDue?: string;
  idPrefix: string;
}) {
  // quick due dates (from today, when the form knows it)
  const chips = minDue ? [["Tomorrow", addDays(minDue, 1)], ["In 2 days", addDays(minDue, 2)], ["Next week", addDays(minDue, 7)]] as const : [];
  return (
    <>
      <Field label="Title" htmlFor={`${idPrefix}-title`}>
        <Input required id={`${idPrefix}-title`} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Instructions" htmlFor={`${idPrefix}-instructions`} hint={`${instructions.length} of ${INSTRUCTIONS_MAX} characters`}>
        <Textarea id={`${idPrefix}-instructions`} rows={4} value={instructions} maxLength={INSTRUCTIONS_MAX} onChange={(e) => setInstructions(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Due date" htmlFor={`${idPrefix}-due`}>
          <Input required id={`${idPrefix}-due`} type="date" value={due} min={minDue} onChange={(e) => setDue(e.target.value)} />
          {chips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {chips.map(([label, d]) => (
                <Btn key={label} size={28} aria-pressed={due === d} onClick={() => setDue(d)}>{label}</Btn>
              ))}
            </div>
          )}
        </Field>
        <Field label="Maximum marks" htmlFor={`${idPrefix}-max`} hint="Optional">
          <Input id={`${idPrefix}-max`} type="number" inputMode="decimal" min={1} max={1000} step="any" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} />
        </Field>
      </div>
      <Field label="Worksheet link" htmlFor={`${idPrefix}-link`} hint="Optional. Must start with https://">
        <Input id={`${idPrefix}-link`} type="url" inputMode="url" placeholder="https://" value={link} maxLength={LINK_MAX} onChange={(e) => setLink(e.target.value)} />
      </Field>
    </>
  );
}

export function HomeworkForm({
  sections, defaultSectionId, defaultSubjectId, today, policy,
}: {
  sections: FormSection[];
  defaultSectionId?: number | null;
  defaultSubjectId?: number | null;
  today: string;
  policy?: ClientFilePolicy | null;
}) {
  const firstSection = sections.find((s) => s.id === defaultSectionId) ?? sections[0];
  const [sectionId, setSectionId] = useState<number>(firstSection?.id ?? 0);
  const [subjectId, setSubjectId] = useState<number>(
    firstSection?.subjects.find((s) => s.id === defaultSubjectId)?.id ?? firstSection?.subjects[0]?.id ?? 0,
  );
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  // most homework is due on the next working day
  const [due, setDue] = useState(() => addDays(today, 1));
  const [link, setLink] = useState("");
  const [maxMarks, setMaxMarks] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  // after setting homework: the section it went to, so the same text can go to another section
  const [lastSet, setLastSet] = useState<{ sectionId: number; subjectId: number } | null>(null);
  const [progress, setProgress] = useState<{ name: string; f: number } | null>(null);
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const kinds = policy ? KINDS.filter((k) => policy.kinds[k]?.on) : [];
  const canAttach = !!policy && policy.teacher_files && kinds.length > 0;
  const maxFiles = policy ? Math.max(policy.max_files, 10) : 0;

  function addFiles(list: FileList | null) {
    setErr(null);
    const picked = [...(list ?? [])];
    if (!policy || !picked.length) return;
    const bad = picked.map((f) => fileProblem(f, policy)).find(Boolean);
    if (bad) { setErr(bad); return; }
    const next = [...files, ...picked];
    if (next.length > maxFiles) { setErr(`You can attach up to ${maxFiles} files.`); return; }
    setFiles(next);
  }
  const [err, setErr] = useState<string | null>(null);

  const section = sections.find((s) => s.id === sectionId);
  const subjects = section?.subjects ?? [];

  function changeSection(id: number) {
    setSectionId(id);
    const next = sections.find((s) => s.id === id)?.subjects ?? [];
    if (!next.some((s) => s.id === subjectId)) setSubjectId(next[0]?.id ?? 0);
  }

  // start a fresh piece of homework (the form keeps the last one's text until then)
  function clear() {
    setTitle(""); setInstructions(""); setDue(addDays(today, 1)); setLink(""); setMaxMarks(""); setFiles([]);
    setDone(false); setLastSet(null);
  }
  // the same homework for another section that has this subject
  const others = lastSet ? sections.filter((x) => x.id !== lastSet.sectionId && x.subjects.some((y) => y.id === lastSet.subjectId)) : [];
  function sameFor(id: number) {
    setSectionId(id);
    if (lastSet) setSubjectId(lastSet.subjectId);
    setDone(false); setLastSet(null);
  }

  function submit() {
    setErr(null); setDone(false);
    if (linkProblem(link)) { setErr("The link must start with https://"); return; }
    start(async () => {
      const res = await createHomework({
        sectionId, subjectId, title, instructions, dueDate: due,
        linkUrl: link.trim() || null, maxMarks: maxMarks.trim() || null,
      });
      if (!res.ok) { setErr(res.error); return; }
      if (files.length && res.id) {
        const problem = await uploadFiles(res.id, null, files, (name, f) => setProgress({ name, f }));
        setProgress(null);
        if (problem) { setErr(`Homework set, but a file did not attach: ${problem} Open the homework to attach it again.`); }
      }
      setFiles([]);
      setLastSet({ sectionId, subjectId });
      setDone(true);
    });
  }

  return (
    <div className="space-y-5">
        <UnsavedGuard dirty={!done && !pending && !!(title.trim() || instructions.trim() || files.length)} what="homework details" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Section" htmlFor="hw-new-section">
            <Select required id="hw-new-section" value={sectionId} onChange={(e) => changeSection(Number(e.target.value))}>
              {sections.map((s) => (<option key={s.id} value={s.id}>{s.label}</option>))}
            </Select>
          </Field>
          <Field label="Subject" htmlFor="hw-new-subject">
            <Select required id="hw-new-subject" value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))}>
              {subjects.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
            </Select>
          </Field>
        </div>
        <HomeworkFields idPrefix="hw-new" minDue={today}
          title={title} setTitle={(v) => { setTitle(v); setLastSet(null); setDone(false); }} instructions={instructions} setInstructions={setInstructions}
          due={due} setDue={setDue} link={link} setLink={setLink} maxMarks={maxMarks} setMaxMarks={setMaxMarks} />
        {canAttach && policy && (
          <Field label="Files" htmlFor="hw-new-files" hint={`Optional. ${allowedLine(policy)}.`}>
            <label className="ct-btn ct-btn-28 cursor-pointer"><Icon name="paperclip" size={18} />Attach files
              <input id="hw-new-files" type="file" multiple className="sr-only" accept={acceptFor(kinds)} disabled={pending} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} /></label>
            {files.length > 0 && (
              <ul className="mt-2 space-y-1">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-[8px] bg-panel py-1 pl-3.5 pr-1"><span className="min-w-0 flex-1"><FileName name={f.name} kind={f.type} /></span>
                    <span className="tabular-nums">{fmtSize(f.size)}</span><IconBtn icon="x" label={`Remove ${f.name}`} disabled={pending} onClick={() => setFiles(files.filter((_, j) => j !== i))} /></li>
                ))}
              </ul>
            )}
          </Field>
        )}
        {progress && <Progress name={progress.name} f={progress.f} />}
        {err && <p className="text-[13px] font-medium text-down" role="alert">{err}</p>}
        <div className="flex items-center gap-3">
          <Button onClick={submit} disabled={pending || !sectionId || !subjectId || !title.trim() || !due || (lastSet !== null && lastSet.sectionId === sectionId && lastSet.subjectId === subjectId)}>
            {pending ? "Saving" : "Set homework"}
          </Button>
          {(title || instructions || link || maxMarks) && !pending && <Button variant="ghost" onClick={clear}>{done ? "Set new homework" : "Clear"}</Button>}
        </div>
        {done && (
          <div className="space-y-3">
            <Note ok>{`Set for ${sections.find((x) => x.id === lastSet?.sectionId)?.label ?? "the section"}.`}</Note>
            {others.length > 0 && <>
              <p>Set the same for another section. The text stays; press Set homework again.{canAttach ? " Files have to be attached again." : ""}</p>
              <div className="flex flex-wrap gap-2">{others.map((o) => <Btn key={o.id} size={28} onClick={() => sameFor(o.id)}>{o.label}</Btn>)}</div>
            </>}
          </div>
        )}
    </div>
  );
}

export type EditableHomework = {
  id: number;
  title: string;
  instructions: string;
  due_date: string;
  link_url: string | null;
  max_marks: number | null;
};

// Edit and delete, shown only on homework the signed-in teacher set.
export function HomeworkOwnerActions({ hw, afterDeleteHref }: { hw: EditableHomework; afterDeleteHref?: string }) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function remove() {
    setErr(null);
    start(async () => {
      const res = await deleteHomework(hw.id);
      if (!res.ok) { setErr(res.error); return; }
      setConfirming(false);
      if (afterDeleteHref) navigate(afterDeleteHref);
    });
  }

  return (
    <>
      <Btn icon="trash" kind="danger" onClick={() => setConfirming(true)}>Delete</Btn>
      <Btn icon="edit" onClick={() => setEditing(true)}>Edit</Btn>
      <ConfirmDialog open={confirming} onClose={() => { setConfirming(false); setErr(null); }} title="Delete this homework?" confirm="Delete" busy={pending} error={err} onConfirm={remove}>
        What the students sent is deleted with it.
      </ConfirmDialog>
      {editing && <EditDialog hw={hw} onClose={() => setEditing(false)} />}
    </>
  );
}

function EditDialog({ hw, onClose }: { hw: EditableHomework; onClose: () => void }) {
  const [title, setTitle] = useState(hw.title);
  const [instructions, setInstructions] = useState(hw.instructions);
  const [due, setDue] = useState(hw.due_date);
  const [link, setLink] = useState(hw.link_url ?? "");
  const [maxMarks, setMaxMarks] = useState(hw.max_marks != null ? String(hw.max_marks) : "");
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function save() {
    setErr(null);
    if (linkProblem(link)) { setErr("The link must start with https://"); return; }
    start(async () => {
      const res = await updateHomework(hw.id, {
        title, instructions, dueDate: due, linkUrl: link.trim() || null, maxMarks: maxMarks.trim() || null,
      });
      if (res.ok) onClose();
      else setErr(res.error);
    });
  }

  return (
    <Dialog title="Edit homework" onClose={onClose}>
      <div className="space-y-3">
        <HomeworkFields idPrefix={`hw-edit-${hw.id}`}
          title={title} setTitle={setTitle} instructions={instructions} setInstructions={setInstructions}
          due={due} setDue={setDue} link={link} setLink={setLink} maxMarks={maxMarks} setMaxMarks={setMaxMarks} />
        {err && <p className="text-[13px] font-medium text-down" role="alert">{err}</p>}
        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button onClick={save} disabled={pending || !title.trim() || !due}>{pending ? "Saving" : "Save changes"}</Button>
        </div>
      </div>
    </Dialog>
  );
}
