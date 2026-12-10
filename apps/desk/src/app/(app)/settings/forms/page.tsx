import { requireConfig } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addForm, addField, toggleField } from "../config-actions";

export const metadata = { title: "Forms" };
type F = { id: number; form_id: number; key: string; label: string; kind: string; required: boolean; options: string[]; show_if: { key: string; eq: string } | null; sort: number; active: boolean };

// The questions each kind of request asks. Answers are checked against the form when a request arrives.
export default async function Forms() {
  const ctx = await requireConfig();
  const db = loose(ctx.db);
  const [{ data: forms }, { data: fields }, { data: types }] = await Promise.all([
    db.from("form").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("form_field").select("*").eq("org_id", ctx.org.id).order("sort").order("id"),
    db.from("ticket_type").select("name, form_id").eq("org_id", ctx.org.id),
  ]);
  const fl = (fields ?? []) as F[];
  const used = new Map<number, string[]>();
  for (const t of (types ?? []) as { name: string; form_id: number | null }[]) if (t.form_id) used.set(t.form_id, [...(used.get(t.form_id) ?? []), t.name]);
  return (
    <div className="space-y-4">
      <PageHeader title="Forms" sub="Questions asked on top of subject and details" />
      <Section title="Add a form"><ActionForm action={addForm} reset className="flex gap-2"><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Form name <input name="name" required maxLength={120} placeholder="Form name" className={inputCls} /></label><Submit className={btnPrimary}>Add</Submit></ActionForm></Section>
      {((forms ?? []) as { id: number; name: string }[]).map((f) => (
        <Section key={f.id} title={f.name} desc={used.get(f.id)?.length ? `Used by: ${used.get(f.id)!.join(", ")}` : "Not used by any request type yet"} flush>
          {fl.filter((x) => x.form_id === f.id).length === 0 ? <Empty>No questions yet.</Empty> : (
            <Table head={[{ label: "Question" }, { label: "Key" }, { label: "Kind" }, { label: "Rules" }, { label: "" }]}>
              {fl.filter((x) => x.form_id === f.id).map((x) => (
                <tr key={x.id} className={x.active ? "" : "opacity-60"}>
                  <td className={td}>{x.label}{x.required ? " *" : ""}</td><td className={`${td} font-mono text-[12px]`}>{x.key}</td>
                  <td className={td}>{x.kind}{x.options?.length ? `: ${x.options.join(", ")}` : ""}</td>
                  <td className={td}>{x.show_if ? `Only if ${x.show_if.key} is ${x.show_if.eq}` : ""}</td>
                  <td className={`${td} text-right`}><ActionForm action={toggleField} className="inline"><input type="hidden" name="id" value={x.id} /><input type="hidden" name="active" value={x.active ? "0" : "1"} /><button className={btnQuiet}>{x.active ? "Hide" : "Show"}</button></ActionForm></td>
                </tr>
              ))}
            </Table>
          )}
          <ActionForm action={addField} reset className="grid gap-3 border-t border-cx-line p-5 sm:grid-cols-2 lg:grid-cols-4">
            <input type="hidden" name="form_id" value={f.id} />
            <div><label className={labelCls} htmlFor={`l${f.id}`}>Question</label><input id={`l${f.id}`} name="label" required maxLength={120} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor={`k${f.id}`}>Key (no spaces)</label><input id={`k${f.id}`} name="key" required maxLength={40} pattern="[a-z][a-z0-9_]*" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor={`t${f.id}`}>Kind</label><select id={`t${f.id}`} name="kind" className={inputCls}><option value="text">Short text</option><option value="longtext">Long text</option><option value="select">Choose one</option><option value="multiselect">Choose several</option><option value="date">Date</option><option value="number">Number</option><option value="student_ref">Student ID</option></select></div>
            <div><label className={labelCls} htmlFor={`s${f.id}`}>Order</label><input id={`s${f.id}`} name="sort" type="number" defaultValue={100} className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor={`o${f.id}`}>Options (one per line, for the choose kinds)</label><textarea id={`o${f.id}`} name="options" rows={2} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor={`sk${f.id}`}>Show only when key</label><input id={`sk${f.id}`} name="show_key" className={inputCls} placeholder="optional" /></div>
            <div><label className={labelCls} htmlFor={`se${f.id}`}>equals</label><input id={`se${f.id}`} name="show_eq" className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor={`h${f.id}`}>Help text</label><input id={`h${f.id}`} name="help" maxLength={300} className={inputCls} /></div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="required" className="accent-cx-text" /> Required</label>
            <div><Submit className={btnGhost}>Add question</Submit></div>
          </ActionForm>
        </Section>
      ))}
    </div>
  );
}
