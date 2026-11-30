import { requireEditor } from "@/lib/editor";
import { LETTER_KINDS, STANDARD_FIELDS } from "@/lib/people";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTemplate, seedTemplates } from "../people-actions";

export const metadata = { title: "Letter templates" };

function TemplateForm({ t }: { t?: { id: number; kind: string; name: string; subject: string | null; body: string; active: boolean } }) {
  const k = t ? String(t.id) : "new";
  return (
    <ActionForm action={saveTemplate} className="space-y-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label htmlFor={`n-${k}`} className={labelCls}>Name</label><input id={`n-${k}`} name="name" required maxLength={120} defaultValue={t?.name ?? ""} className={inputCls} /></div>
        <div>
          <label htmlFor={`k-${k}`} className={labelCls}>Kind</label>
          <select id={`k-${k}`} name="kind" defaultValue={t?.kind ?? "other"} className={inputCls}>
            {Object.entries(LETTER_KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div><label htmlFor={`s-${k}`} className={labelCls}>Subject</label><input id={`s-${k}`} name="subject" maxLength={200} defaultValue={t?.subject ?? ""} className={inputCls} /></div>
      </div>
      <div>
        <label htmlFor={`b-${k}`} className={labelCls}>Letter</label>
        <textarea id={`b-${k}`} name="body" required rows={t ? 12 : 8} maxLength={12000} defaultValue={t?.body ?? ""} className={`${inputCls} font-mono text-[13px]`} />
      </div>
      <div className="flex items-center gap-4">
        {t && <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="active" defaultChecked={t.active} className="h-4 w-4 rounded border-cx-line-strong" /> In use</label>}
        <Submit className={t ? btnGhost : btnPrimary}>{t ? "Save template" : "Add template"}</Submit>
      </div>
    </ActionForm>
  );
}

export default async function Letters() {
  const { db, org } = await requireEditor();
  const { data: templates } = await db.from("letter_template").select("id, kind, name, subject, body, active").eq("org_id", org.id).order("name");

  return (
    <div>
      <PageHeader title="Letter templates" sub="Appointment, confirmation, experience, relieving and salary certificate letters">
        {!templates?.length && <ActionForm action={seedTemplates}><Submit className={btnPrimary} pending="Adding">Add the standard letters</Submit></ActionForm>}
      </PageHeader>

      <Section title="Merge fields" desc="Write these in a letter and they are replaced with the employee's details when it is issued.">
        <p className="font-mono text-[12.5px] leading-6 text-cx-text-2">{STANDARD_FIELDS.map((f) => `{{${f}}}`).join("  ")}</p>
        <p className="mt-2 text-[13px] text-cx-muted">Any other field you write, for example {"{{purpose}}"} or {"{{salary_statement}}"}, is asked for when the letter is issued.</p>
      </Section>

      <div className="mt-4 space-y-4">
        {templates?.length ? templates.map((t) => (
          <Section key={t.id} title={t.name} desc={t.active ? undefined : "Not in use"}>
            <TemplateForm t={t} />
          </Section>
        )) : <Section><Empty>No templates yet.</Empty></Section>}
        <Section title="New template"><TemplateForm /></Section>
      </div>
    </div>
  );
}
