"use client";
import { useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea, Select } from "@/components/ui/field";
import { Dialog } from "@/components/students/student-form";
import { useNavigate } from "@/components/nav-progress";
import { createHomework, updateHomework, deleteHomework } from "@/app/dashboard/homework/actions";
import { uploadFiles, fileProblem, allowedLine, Progress, type ClientFilePolicy } from "@/components/homework/files";
import { KINDS, acceptFor, fmtSize } from "@/lib/files/kinds";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";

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
        <Input id={`${idPrefix}-title`} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Instructions" htmlFor={`${idPrefix}-instructions`} hint={`${instructions.length} of ${INSTRUCTIONS_MAX} characters`}>
        <Textarea id={`${idPrefix}-instructions`} rows={4} value={instructions} maxLength={INSTRUCTIONS_MAX} onChange={(e) => setInstructions(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Due date" htmlFor={`${idPrefix}-due`}>
          <Input id={`${idPrefix}-due`} type="date" value={due} min={minDue} onChange={(e) => setDue(e.target.value)} />
          {chips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {chips.map(([label, d]) => (
                <button key={label} type="button" onClick={() => setDue(d)} aria-pressed={due === d}
                  className={`h-8 rounded-sm border px-2.5 text-[12px] font-medium ${due === d ? "border-[#0F6CBD] bg-[#EBF3FC] text-[#0F6CBD]" : "border-hair bg-surface text-ink-700 hover:bg-panel"}`}>{label}</button>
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
    <Card className="self-start">
      <CardHeader title="Set homework" />
      <CardBody className="space-y-3 pt-3">
        <UnsavedGuard dirty={!done && !pending && !!(title.trim() || instructions.trim() || files.length)} what="homework details" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Section" htmlFor="hw-new-section">
            <Select id="hw-new-section" value={sectionId} onChange={(e) => changeSection(Number(e.target.value))}>
              {sections.map((s) => (<option key={s.id} value={s.id}>{s.label}</option>))}
            </Select>
          </Field>
          <Field label="Subject" htmlFor="hw-new-subject">
            <Select id="hw-new-subject" value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))}>
              {subjects.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
            </Select>
          </Field>
        </div>
        <HomeworkFields idPrefix="hw-new" minDue={today}
          title={title} setTitle={(v) => { setTitle(v); setLastSet(null); setDone(false); }} instructions={instructions} setInstructions={setInstructions}
          due={due} setDue={setDue} link={link} setLink={setLink} maxMarks={maxMarks} setMaxMarks={setMaxMarks} />
        {canAttach && policy && (
          <Field label="Files" htmlFor="hw-new-files" hint={`Optional. ${allowedLine(policy)}.`}>
            <input id="hw-new-files" type="file" multiple accept={acceptFor(kinds)} disabled={pending}
              onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
              className="block w-full text-[13px] text-ink-700 file:mr-3 file:rounded-sm file:border file:border-hair file:bg-surface file:px-3 file:py-1.5 file:text-[13px] file:font-medium" />
            {files.length > 0 && (
              <ul className="mt-2 space-y-1">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-[13px]">
                    <span className="min-w-0 truncate text-ink-900">{f.name}</span>
                    <span className="shrink-0 tabular text-ink-500">{fmtSize(f.size)}</span>
                    <button type="button" disabled={pending} className="shrink-0 text-down hover:underline" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</button>
                  </li>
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
          <div role="status" className="rounded-sm border border-hair bg-panel px-3 py-2 text-[13px] text-ink-900">
            <span className="font-medium text-up">Homework set for {sections.find((x) => x.id === lastSet?.sectionId)?.label ?? "the section"}.</span>
            {others.length > 0 && <>
              <span className="ml-1">Set the same for:</span>
              <span className="mt-1.5 flex flex-wrap gap-1.5">
                {others.map((o) => <Button key={o.id} size="sm" variant="subtle" onClick={() => sameFor(o.id)}>{o.label}</Button>)}
              </span>
              <span className="mt-1 block text-[12px] text-ink-500">The title and instructions stay filled in; check them, then press Set homework.{canAttach ? " Files are not copied; attach them again if needed." : ""}</span>
            </>}
          </div>
        )}
      </CardBody>
    </Card>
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
    <div className="flex flex-wrap items-center gap-2">
      {confirming ? (
        <>
          <span className="text-[13px] text-ink-700">Delete this homework and its submissions?</span>
          <Button size="sm" variant="danger" disabled={pending} onClick={remove}>{pending ? "Deleting" : "Delete"}</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setConfirming(false); setErr(null); }}>Cancel</Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="subtle" onClick={() => setEditing(true)}>Edit</Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>Delete</Button>
        </>
      )}
      {err && <span className="text-[13px] font-medium text-down" role="alert">{err}</span>}
      {editing && <EditDialog hw={hw} onClose={() => setEditing(false)} />}
    </div>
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
