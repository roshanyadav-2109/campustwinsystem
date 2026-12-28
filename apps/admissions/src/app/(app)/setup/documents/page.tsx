import { PhoneDocuments } from "@/phone/setup/documents";
import { onPhone } from "@/phone/on-phone";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { CATEGORIES } from "@/lib/portal";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, labelCls, btnPrimary, btnQuiet } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { deleteRule, saveRule } from "./actions";

export const metadata = { title: "Document checklist" };
export const dynamic = "force-dynamic";

type Rule = { id: number; programme_id: number | null; category: string | null; label: string; required: boolean; needs_original: boolean };
const CATS: [string, string][] = [...CATEGORIES, ["pwd", "Person with disability"]];
const CAT = Object.fromEntries(CATS);
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Fields({ r, programmes }: { r?: Rule; programmes: { id: number; name: string }[] }) {
  const k = r ? `-${r.id}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="sm:col-span-2"><label htmlFor={`label${k}`} className={labelCls}>Document<Req /></label><input id={`label${k}`} name="label" required maxLength={120} defaultValue={r?.label ?? ""} placeholder="Caste certificate" className={inputCls} /></div>
      <div><label htmlFor={`prog${k}`} className={labelCls}>Programme</label>
        <select id={`prog${k}`} name="programme_id" defaultValue={r?.programme_id ?? ""} className={inputCls}><option value="">Every programme</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <div><label htmlFor={`cat${k}`} className={labelCls}>Asked from</label>
        <select id={`cat${k}`} name="category" defaultValue={r?.category ?? ""} className={inputCls}><option value="">Everyone</option>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="required" defaultChecked={r ? r.required : true} className="h-4 w-4 accent-cx-text" /> Needed (otherwise optional)</label>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="needs_original" defaultChecked={r?.needs_original ?? false} className="h-4 w-4 accent-cx-text" /> Original to be seen</label>
    </div>
  );
}

export default async function Documents() {
  const ctx = await requireHead();
  const [{ data }, programmes] = await Promise.all([
    loose(ctx.db).from("doc_rule").select("id, programme_id, category, label, required, needs_original").eq("org_id", ctx.org.id).order("id"),
    programmesOf(ctx),
  ]);
  const rules = (data ?? []) as Rule[];
  const prog = (id: number | null) => (id == null ? "Every programme" : programmes.find((p) => p.id === id)?.name ?? "A programme");
  const who = (r: Rule) => (r.category ? CAT[r.category] ?? r.category : "Everyone");
  const phone = await onPhone();
  const sheet = (r: Rule) => (
    <>
                    <ActionForm action={saveRule} className="space-y-4"><Fields r={r} programmes={programmes} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                    <ActionForm action={deleteRule} className="mt-5 border-t border-cx-line pt-4"><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove this document</Submit></ActionForm>
    </>
  );
  return (
    <div>
      <PageHeader title="Document checklist">
        <Panel button="Add document" title="Add document" className={btnPrimary}>
          <ActionForm action={saveRule} reset className="space-y-4"><Fields programmes={programmes} /><Submit className={btnPrimary} pending="Adding">Add document</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && rules.length ? <PhoneDocuments rows={rules.map((r) => ({ id: r.id, label: r.label, small: `${prog(r.programme_id)}, ${who(r).toLowerCase()}`, required: r.required, sheet: sheet(r) }))} /> : (
      <Section className="pt-4" flush>
        {rules.length ? (
          <Table head={[{ label: "Document" }, { label: "Programme", hide: true }, { label: "Asked from", hide: true }, { label: "Needed" }, { label: "Original", hide: true }, { label: "" }]}>
            {rules.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="block font-medium">{r.label}</span><span className="block text-[12.5px] text-cx-muted md:hidden">{prog(r.programme_id)}, {who(r).toLowerCase()}</span></td>
                <td className={tdHide}>{prog(r.programme_id)}</td>
                <td className={tdHide}>{who(r)}</td>
                <td className={td}><Chip tone={r.required ? "info" : "off"}>{r.required ? "Needed" : "Optional"}</Chip></td>
                <td className={tdHide}>{r.needs_original ? <Chip tone="warn">To be seen</Chip> : <span className="text-cx-faint">No</span>}</td>
                <td className={`${td} text-right`}>
                  <Panel button="Edit" title={r.label} label={`Edit ${r.label}`}>{sheet(r)}                  </Panel>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No documents yet</Empty>}
      </Section>
      )}
    </div>
  );
}
