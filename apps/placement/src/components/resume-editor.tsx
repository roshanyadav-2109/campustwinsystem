"use client";
import { useState } from "react";
import type { Entry, ResumeData } from "@/lib/resume";
import { LIMITS, TEMPLATES } from "@/lib/resume";
import { ActionForm, Submit, type ActionResult } from "@/components/action-form";
import { btnGhost, btnPrimary, btnQuiet, inputCls, labelCls } from "@/components/ui";

type Field = { k: keyof Entry; label: string; wide?: boolean; area?: boolean; ph?: string };
const GROUPS: { name: "experience" | "projects" | "certifications" | "links"; title: string; fields: Field[] }[] = [
  { name: "experience", title: "Experience and internships", fields: [
    { k: "role", label: "Role" }, { k: "organisation", label: "Organisation" }, { k: "from", label: "From", ph: "Jun 2025" }, { k: "to", label: "To", ph: "Aug 2025" },
    { k: "description", label: "What you did", wide: true, area: true }] },
  { name: "projects", title: "Projects", fields: [
    { k: "title", label: "Title" }, { k: "role", label: "Your role" }, { k: "from", label: "From" }, { k: "to", label: "To" },
    { k: "description", label: "Description", wide: true, area: true }, { k: "link", label: "Link (https)", wide: true }] },
  { name: "certifications", title: "Certifications", fields: [
    { k: "name", label: "Name" }, { k: "issuer", label: "Issuer" }, { k: "year", label: "Year" }, { k: "link", label: "Link (https)" }] },
  { name: "links", title: "Other links", fields: [{ k: "label", label: "Label" }, { k: "url", label: "Address (https)" }] },
];

function Group({ g, initial }: { g: (typeof GROUPS)[number]; initial: Entry[] }) {
  const max = LIMITS[g.name];
  // stable keys so removing a middle entry keeps the others' typed values
  const [rows, setRows] = useState<{ key: number; e: Entry }[]>(initial.map((e, i) => ({ key: i, e })));
  const [next, setNext] = useState(initial.length);
  return (
    <fieldset className="rounded-md border border-cx-line p-3">
      <legend className="px-1 text-[13px] font-medium text-cx-text">{g.title}</legend>
      {rows.map(({ key, e: r }, i) => (
        <div key={key} className="mb-3 grid gap-2 border-b border-cx-line pb-3 last:mb-0 last:border-0 sm:grid-cols-2">
          {g.fields.map((f) => (
            <div key={f.k} className={f.wide ? "sm:col-span-2" : ""}>
              <label className={labelCls} htmlFor={`${g.name}.${i}.${f.k}`}>{f.label}</label>
              {f.area
                ? <textarea id={`${g.name}.${i}.${f.k}`} name={`${g.name}.${i}.${f.k}`} defaultValue={r[f.k] ?? ""} rows={3} maxLength={1500} className={inputCls} />
                : <input id={`${g.name}.${i}.${f.k}`} name={`${g.name}.${i}.${f.k}`} defaultValue={r[f.k] ?? ""} maxLength={200} placeholder={f.ph} className={inputCls} />}
            </div>
          ))}
          <div className="sm:col-span-2"><button type="button" className={btnQuiet} onClick={() => setRows(rows.filter((x) => x.key !== key))}>Remove</button></div>
        </div>
      ))}
      {rows.length < max && <button type="button" className={btnGhost} onClick={() => { setRows([...rows, { key: next, e: {} }]); setNext(next + 1); }}>Add</button>}
    </fieldset>
  );
}

export function ResumeEditor({ id, title, template, data, showPhoto, photoAllowed, save, readOnly }: {
  id: number; title: string; template: string; data: ResumeData; showPhoto: boolean; photoAllowed: boolean; readOnly: boolean;
  save: (prev: ActionResult, f: FormData) => Promise<ActionResult>;
}) {
  return (
    <ActionForm action={save} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="title" className={labelCls}>Resume name</label><input id="title" name="title" maxLength={80} defaultValue={title} className={inputCls} /></div>
        <div>
          <label htmlFor="template" className={labelCls}>Template</label>
          <select id="template" name="template" defaultValue={template} className={inputCls}>{TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
        </div>
      </div>
      <div><label htmlFor="summary" className={labelCls}>Summary</label><textarea id="summary" name="summary" rows={3} maxLength={1200} defaultValue={data.summary ?? ""} className={inputCls} /></div>
      <div><label htmlFor="skills" className={labelCls}>Skills (comma separated)</label><input id="skills" name="skills" defaultValue={(data.skills ?? []).join(", ")} className={inputCls} /></div>
      {GROUPS.map((g) => <Group key={g.name} g={g} initial={(data[g.name] ?? []) as Entry[]} />)}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="achievements" className={labelCls}>Achievements (one per line)</label><textarea id="achievements" name="achievements" rows={4} defaultValue={(data.achievements ?? []).join("\n")} className={inputCls} /></div>
        <div><label htmlFor="activities" className={labelCls}>Activities (one per line)</label><textarea id="activities" name="activities" rows={4} defaultValue={(data.activities ?? []).join("\n")} className={inputCls} /></div>
      </div>
      {photoAllowed && (
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="show_photo" defaultChecked={showPhoto} /> Show my photo (Modern and Compact templates)</label>
      )}
      <p className="text-[12.5px] text-cx-muted">Education, CGPA and marks are added from your institution record when the resume is shown; they cannot be typed here.</p>
      {!readOnly && <Submit className={btnPrimary}>Save resume</Submit>}
    </ActionForm>
  );
}
