import { PhoneScoring } from "@/phone/setup/scoring";
import { onPhone } from "@/phone/on-phone";
import { requireHead } from "@/lib/context";
import { loose } from "@/lib/loose";
import { SCORE_FIELDS, SCORE_FIELD_NAME, SCORE_OPS, SCORE_OP_NAME } from "@/lib/channels";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { saveScoreRule, deleteScoreRule, rescoreAll } from "./actions";

export const metadata = { title: "Hot, warm, cold" };
export const dynamic = "force-dynamic";

type R = { id: number; label: string; field: string; op: string; value: string | null; points: number; is_active: boolean };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

function Fields({ r }: { r?: R }) {
  const k = r ? `-${r.id}` : "";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="sm:col-span-2"><label htmlFor={`sl${k}`} className={labelCls}>Name<Req /></label><input id={`sl${k}`} name="label" required maxLength={80} defaultValue={r?.label ?? ""} placeholder="Scored above 80 in the last exam" className={inputCls} /></div>
      <div><label htmlFor={`sf${k}`} className={labelCls}>Look at<Req /></label>
        <select id={`sf${k}`} name="field" required defaultValue={r?.field ?? "last_exam_pct"} className={inputCls}>{SCORE_FIELDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`so${k}`} className={labelCls}>Test<Req /></label>
        <select id={`so${k}`} name="op" required defaultValue={r?.op ?? "at_least"} className={inputCls}>{SCORE_OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor={`sv${k}`} className={labelCls}>Value (not needed for &quot;is yes&quot;)</label><input id={`sv${k}`} name="value" maxLength={120} defaultValue={r?.value ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`sp${k}`} className={labelCls}>Points (-50 to 50)<Req /></label><input id={`sp${k}`} name="points" type="number" required min={-50} max={50} defaultValue={r?.points ?? 5} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_active" defaultChecked={r ? r.is_active : true} className="h-4 w-4 accent-cx-text" /> In use</label>
    </div>
  );
}

// Points added to an enquiry's score on top of the stage score. Changes apply as enquiries change; "Score all again" applies them now.
export default async function Scoring() {
  const ctx = await requireHead();
  const { data } = await loose(ctx.db).from("score_rule").select("id, label, field, op, value, points, is_active").eq("org_id", ctx.org.id).order("id");
  const rules = (data ?? []) as R[];
  const test = (r: R) => `${SCORE_FIELD_NAME[r.field] ?? r.field} ${SCORE_OP_NAME[r.op] ?? r.op}${r.op !== "yes" && r.value ? ` ${r.value}` : ""}`;
  const phone = await onPhone();
  const sheet = (r: R) => (
    <>
                    <ActionForm action={saveScoreRule} className="space-y-4"><Fields r={r} /><Submit className={btnPrimary}>Save</Submit></ActionForm>
                    <ActionForm action={deleteScoreRule} className="mt-5 border-t border-cx-line pt-4"><input type="hidden" name="id" value={r.id} /><ConfirmSubmit className={btnQuiet} message="Delete this rule?" pending="Deleting">Delete this rule</ConfirmSubmit></ActionForm>
    </>
  );
  return (
    <div>
      <PageHeader title="Hot, warm, cold">
        <ActionForm action={rescoreAll}><ConfirmSubmit className={btnGhost} message="Score every open enquiry again with the rules below?" pending="Scoring">Score all again</ConfirmSubmit></ActionForm>
        <Panel button="Add rule" title="Add rule" className={btnPrimary}>
          <ActionForm action={saveScoreRule} reset className="space-y-4"><Fields /><Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
        </Panel>
      </PageHeader>
      {phone && rules.length ? <PhoneScoring rows={rules.map((r) => ({ id: r.id, name: r.label, test: test(r), points: r.points, on: r.is_active, sheet: sheet(r) }))} /> : (
      <Section className="pt-4" flush>
        {rules.length ? (
          <Table head={[{ label: "Rule" }, { label: "Test", hide: true }, { label: "Points" }, { label: "State", hide: true }, { label: "" }]}>
            {rules.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className={`block font-medium ${r.is_active ? "" : "text-cx-faint"}`}>{r.label}</span><span className="block text-[12.5px] text-cx-muted md:hidden">{test(r)}</span></td>
                <td className={tdHide}>{test(r)}</td>
                <td className={td}><span className={`inline-flex h-[26px] min-w-[44px] items-center justify-center rounded-md px-2 text-[13px] font-semibold tabular-nums ${r.points > 0 ? "bg-[#e1f8ec] text-[#0f7f50]" : r.points < 0 ? "bg-[#ffe9ed] text-[#c1223f]" : "bg-[#eff1f5] text-[#565c6b]"}`}>{r.points > 0 ? `+${r.points}` : r.points}</span></td>
                <td className={tdHide}><Chip tone={r.is_active ? "ok" : "off"}>{r.is_active ? "In use" : "Not used"}</Chip></td>
                <td className={`${td} text-right`}>
                  <Panel button="Edit" title={r.label} label={`Edit ${r.label}`}>{sheet(r)}                  </Panel>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No rules yet. Enquiries are scored by their stage only.</Empty>}
      </Section>
      )}
    </div>
  );
}
