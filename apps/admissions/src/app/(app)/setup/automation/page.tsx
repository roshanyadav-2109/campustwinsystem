import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { STAGES, STAGE_NAME } from "@/lib/leads";
import { AUTO_ACTIONS, AUTO_ACTION_NAME, AUTO_TRIGGERS, AUTO_TRIGGER_NAME } from "@/lib/channels";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveAutomation, runNow } from "./actions";

export const metadata = { title: "Simple reminders" };
export const dynamic = "force-dynamic";

type R = { id: number; name: string; trigger: string; stage: string | null; after_hours: number; action: string; template_id: number | null; task_title: string | null; is_active: boolean };
type T = { id: number; name: string; channel: string };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Fields({ r, templates }: { r?: R; templates: T[] }) {
  const k = r ? `-${r.id}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="sm:col-span-2"><label htmlFor={`an${k}`} className={labelCls}>Name<Req /></label><input id={`an${k}`} name="name" required maxLength={80} defaultValue={r?.name ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`at${k}`} className={labelCls}>When<Req /></label>
        <select id={`at${k}`} name="trigger" required defaultValue={r?.trigger ?? "new_untouched"} className={inputCls}>{AUTO_TRIGGERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`as${k}`} className={labelCls}>Stage (when it has sat in a stage)</label>
        <select id={`as${k}`} name="stage" defaultValue={r?.stage ?? ""} className={inputCls}><option value="">Not needed</option>{STAGES.filter(([v]) => v !== "admitted" && v !== "lost").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`ah${k}`} className={labelCls}>After how many hours<Req /></label><input id={`ah${k}`} name="after_hours" type="number" required min={1} max={2160} defaultValue={r?.after_hours ?? 24} className={inputCls} /></div>
      <div><label htmlFor={`aa${k}`} className={labelCls}>Then<Req /></label>
        <select id={`aa${k}`} name="action" required defaultValue={r?.action ?? "task"} className={inputCls}>{AUTO_ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`atk${k}`} className={labelCls}>Task to give (for a task)</label><input id={`atk${k}`} name="task_title" maxLength={200} defaultValue={r?.task_title ?? ""} placeholder="Call this enquiry" className={inputCls} /></div>
      <div><label htmlFor={`atp${k}`} className={labelCls}>Template (for a message)</label>
        <select id={`atp${k}`} name="template_id" defaultValue={r?.template_id ?? ""} className={inputCls}><option value="">Not needed</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_active" defaultChecked={r ? r.is_active : true} className="h-4 w-4 accent-cx-text" /> In use</label>
    </div>
  );
}

// Follow-up rules: when something sits too long, give a task, send a message, hand it over or mark it cold. They run by themselves every
// 15 minutes; "Run now" checks right away.
export default async function Automation() {
  const ctx = await requireHead();
  const db = loose(ctx.db);
  const [{ data }, { data: tpl }] = await Promise.all([
    db.from("automation").select("id, name, trigger, stage, after_hours, action, template_id, task_title, is_active").eq("org_id", ctx.org.id).order("id"),
    db.from("template").select("id, name, channel").eq("org_id", ctx.org.id).eq("is_active", true).order("name"),
  ]);
  const rules = (data ?? []) as R[];
  const templates = (tpl ?? []) as T[];
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title="Simple reminders" sub="One-step rules that watch for enquiries and applications that need attention. They run every 15 minutes.">
        <ActionForm action={runNow}><Submit className={btnGhost} pending="Running">Run now</Submit></ActionForm>
      </PageHeader>
      <Section flush>
        {rules.length ? (
          <Table head={[{ label: "Rule" }, { label: "When" }, { label: "Then" }, { label: "" }]}>
            {rules.map((r) => (
              <tr key={r.id} className="align-top">
                <td className={td}><span className={r.is_active ? "text-cx-text" : "text-cx-faint"}>{r.name}</span></td>
                <td className={td}>{AUTO_TRIGGER_NAME[r.trigger] ?? r.trigger}{r.stage ? ` (${STAGE_NAME[r.stage] ?? r.stage})` : ""}, after {r.after_hours} hours</td>
                <td className={td}>{AUTO_ACTION_NAME[r.action] ?? r.action}</td>
                <td className={`${td} text-right`}>
                  <details className="text-left">
                    <summary className={`${btnGhost} cursor-pointer list-none`}>Edit</summary>
                    <div className="mt-3 w-[min(640px,80vw)] rounded-md border border-cx-line bg-cx-card p-4">
                      <ActionForm action={saveAutomation} className="space-y-3"><Fields r={r} templates={templates} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                    </div>
                  </details>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No rules yet.</Empty>}
      </Section>
      <Section title="Add a rule">
        <ActionForm action={saveAutomation} reset className="space-y-3"><Fields templates={templates} /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
      </Section>
    </div>
  );
}
