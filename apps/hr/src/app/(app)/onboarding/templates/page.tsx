import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { ROLE_LABEL, TASK_ROLES } from "@/lib/recruit";
import { DOC_KINDS, STAFF_CATEGORIES } from "@/lib/people";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addChecklistTask, deleteChecklistTask, saveChecklist } from "../actions";

export const metadata = { title: "Onboarding checklists" };

type Tt = { id: number; template_id: number; title: string; detail: string | null; assignee_role: string; due_after_days: number; document_kind: string | null; sort: number };

export default async function Templates() {
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const [{ data: t }, { data: tasks }] = await Promise.all([
    db.from("onboarding_template").select("id, name, staff_category, active").eq("org_id", ctx.org.id).order("name"),
    db.from("onboarding_template_task").select("*").eq("org_id", ctx.org.id).order("sort"),
  ]);
  const all = (tasks ?? []) as Tt[];
  return (
    <div className="max-w-[860px]">
      <PageHeader title="Onboarding checklists" sub="Tasks for each new joiner. Due dates count from the joining date." />
      <div className="space-y-4">
        {(t ?? []).map((c: { id: number; name: string; staff_category: string | null; active: boolean }) => (
          <Section key={c.id} title={c.name} desc={c.active ? undefined : "Not in use"}>
            <ul className="divide-y divide-cx-line">
              {all.filter((x) => x.template_id === c.id).map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                  <div>
                    <p className="text-[14px] text-cx-text">{x.title}</p>
                    <p className="text-[12.5px] text-cx-muted">{ROLE_LABEL[x.assignee_role]} · {x.due_after_days >= 0 ? `${x.due_after_days} days after joining` : `${-x.due_after_days} days before joining`}{x.document_kind ? ` · collects ${DOC_KINDS.find(([k]) => k === x.document_kind)?.[1]}` : ""}</p>
                  </div>
                  <ActionForm action={deleteChecklistTask}><input type="hidden" name="id" value={x.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>
                </li>
              ))}
            </ul>
            <ActionForm action={addChecklistTask} reset className="mt-4 grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-3">
              <input type="hidden" name="template_id" value={c.id} />
              <div className="sm:col-span-3"><label htmlFor={`ct-${c.id}`} className={labelCls}>Add a task</label><input id={`ct-${c.id}`} name="title" required maxLength={150} className={inputCls} /></div>
              <div><label htmlFor={`cr-${c.id}`} className={labelCls}>Done by</label><select required id={`cr-${c.id}`} name="assignee_role" className={inputCls}>{TASK_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label htmlFor={`cd-${c.id}`} className={labelCls}>Due (days after joining)</label><input id={`cd-${c.id}`} name="due_after_days" type="number" min={-60} max={365} defaultValue={7} className={inputCls} /></div>
              <div><label htmlFor={`ck-${c.id}`} className={labelCls}>Collects a document</label><select id={`ck-${c.id}`} name="document_kind" className={inputCls}><option value="">No</option>{DOC_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div className="sm:col-span-3"><Submit className={btnGhost} pending="Adding">Add task</Submit></div>
            </ActionForm>
            <ActionForm action={saveChecklist} className="mt-4 flex flex-wrap items-end gap-3 border-t border-cx-line pt-4">
              <input type="hidden" name="id" value={c.id} />
              <div><label htmlFor={`cn-${c.id}`} className={labelCls}>Name</label><input id={`cn-${c.id}`} name="name" defaultValue={c.name} required maxLength={100} className={inputCls} /></div>
              <div><label htmlFor={`cc-${c.id}`} className={labelCls}>For</label><select id={`cc-${c.id}`} name="staff_category" defaultValue={c.staff_category ?? ""} className={inputCls}><option value="">Everyone</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <label className="flex items-center gap-2 pb-2 text-[13.5px] text-cx-text"><input type="checkbox" name="active" defaultChecked={c.active} className="h-4 w-4 rounded border-cx-line-strong" /> In use</label>
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </ActionForm>
          </Section>
        ))}
        {!(t ?? []).length && <Section><Empty>No checklist yet.</Empty></Section>}
        <Section title="New checklist">
          <ActionForm action={saveChecklist} reset className="flex flex-wrap items-end gap-3">
            <div><label htmlFor="nc-n" className={labelCls}>Name</label><input id="nc-n" name="name" required maxLength={100} className={inputCls} /></div>
            <div><label htmlFor="nc-c" className={labelCls}>For</label><select id="nc-c" name="staff_category" className={inputCls}><option value="">Everyone</option>{STAFF_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <Submit className={btnPrimary} pending="Adding">Add checklist</Submit>
          </ActionForm>
        </Section>
      </div>
    </div>
  );
}
