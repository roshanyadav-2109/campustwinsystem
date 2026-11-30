import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTemplate } from "../actions";

export const metadata = { title: "Promotion templates" };

type Sec = { key: string; title: string; kind: string; min?: number | null; max?: number | null };
type T = { id: number; name: string; format: string; from_level: string | null; to_level: string | null; min_years: number; note: string | null; sections: Sec[]; rules: string[]; stages: { name: string }[]; active: boolean };

function Form({ t }: { t?: T }) {
  const k = t ? String(t.id) : "new";
  const sections = (t?.sections ?? []).map((s) => [s.key, s.title, s.kind, s.min ?? "", s.max ?? ""].join(" | ")).join("\n");
  return (
    <ActionForm action={saveTemplate} className="space-y-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label htmlFor={`pn-${k}`} className={labelCls}>Name</label><input id={`pn-${k}`} name="name" required maxLength={120} defaultValue={t?.name ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`pf-${k}`} className={labelCls}>Format</label>
          <select id={`pf-${k}`} name="format" defaultValue={t?.format ?? "custom"} className={inputCls}>
            <option value="api">Scored (API points)</option><option value="qualitative">No scores (qualitative)</option><option value="custom">Custom</option>
          </select></div>
        <div><label htmlFor={`pa-${k}`} className={labelCls}>From level</label><input id={`pa-${k}`} name="from_level" maxLength={120} defaultValue={t?.from_level ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`pb-${k}`} className={labelCls}>To level</label><input id={`pb-${k}`} name="to_level" maxLength={120} defaultValue={t?.to_level ?? ""} className={inputCls} /></div>
        <div><label htmlFor={`py-${k}`} className={labelCls}>Years needed in the level</label><input id={`py-${k}`} name="min_years" type="number" min={0} max={40} step="0.5" defaultValue={t?.min_years ?? 0} className={inputCls} /></div>
      </div>
      <div><label htmlFor={`ps-${k}`} className={labelCls}>Sections, one per line: key | title | score or narrative | minimum | maximum</label>
        <textarea id={`ps-${k}`} name="sections" rows={5} defaultValue={sections} className={`${inputCls} font-mono text-[12.5px]`} placeholder="cat1 | Category I: teaching | score | 75 |" /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`pr-${k}`} className={labelCls}>Declarations the person must make, one per line</label>
          <textarea id={`pr-${k}`} name="rules" rows={4} defaultValue={(t?.rules ?? []).join("\n")} className={inputCls} /></div>
        <div><label htmlFor={`pg-${k}`} className={labelCls}>Committee stages in order, one per line</label>
          <textarea id={`pg-${k}`} name="stages" rows={4} defaultValue={(t?.stages ?? []).map((s) => s.name).join("\n")} className={inputCls} /></div>
      </div>
      <div><label htmlFor={`pt-${k}`} className={labelCls}>Note shown on the file</label><input id={`pt-${k}`} name="note" maxLength={1000} defaultValue={t?.note ?? ""} className={inputCls} /></div>
      <div className="flex items-center gap-4">
        {t && <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="active" defaultChecked={t.active} className="h-4 w-4 rounded border-cx-line-strong" /> In use</label>}
        <Submit className={t ? btnGhost : btnPrimary}>{t ? "Save template" : "Add template"}</Submit>
      </div>
    </ActionForm>
  );
}

export default async function Templates() {
  const ctx = await requireEditor();
  const { data } = await loose(ctx.db).from("promotion_template").select("*").eq("org_id", ctx.org.id).order("name");
  return (
    <div className="max-w-[900px]">
      <PageHeader title="Promotion templates" sub="Scored or no-score formats. Edit them to match the rules that apply to your institution." />
      <div className="space-y-4">
        {((data ?? []) as T[]).map((t) => <Section key={t.id} title={t.name} desc={t.active ? t.note ?? undefined : "Not in use"}><Form t={t} /></Section>)}
        <Section title="New template"><Form /></Section>
      </div>
    </div>
  );
}
