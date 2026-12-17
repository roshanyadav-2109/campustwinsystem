import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { MERIT_PARTS, TIE_BREAKS, type MeritRule } from "@/lib/selection";
import { CATEGORIES } from "@/lib/portal";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveRule } from "../actions";

export const metadata = { title: "Merit rules" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const TIE_LINES = 5;

// How each programme ranks its applicants: weights, lowest marks, what must be done first, and what breaks a tie. Heads edit; others read.
export default async function Rules() {
  const ctx = await requireOffice();
  const [{ data }, programmes] = await Promise.all([
    loose(ctx.db).from("merit_rule").select("*").eq("org_id", ctx.org.id),
    programmesOf(ctx),
  ]);
  const rules = new Map(((data ?? []) as MeritRule[]).map((r) => [r.programme_id, r]));
  const dis = !ctx.isHead;
  return (
    <div className="max-w-[900px] space-y-4">
      <PageHeader title="Merit rules" sub={ctx.isHead ? "One rule for each programme. The weights add up to 100." : "How each programme ranks its applicants. Only an admissions head changes this."} />
      {programmes.length ? programmes.map((p) => {
        const r = rules.get(p.id);
        const ties = r?.tie_breaks ?? ["entrance", "last_exam", "older", "earlier_applied"];
        const w = (k: string) => Number((r as unknown as Record<string, number> | undefined)?.[k] ?? (k === "w_last_exam" ? 100 : 0));
        return (
          <Section key={p.id} title={p.name} desc={r ? undefined : "No rule yet. Merit rounds need one."}>
            <ActionForm action={saveRule} className="space-y-4">
              <fieldset disabled={dis} className="space-y-4">
                <input type="hidden" name="programme_id" value={p.id} />
                <div>
                  <p className={labelCls}>Weight of each part (percent)<Req /></p>
                  <div className="grid gap-3 sm:grid-cols-5">
                    {MERIT_PARTS.map(([k, l]) => (
                      <div key={k}><label htmlFor={`w_${k}-${p.id}`} className="mb-1 block text-[12px] text-cx-muted">{l}</label>
                        <input id={`w_${k}-${p.id}`} name={`w_${k}`} type="number" min={0} max={100} step="any" required defaultValue={w(`w_${k}`)} className={inputCls} /></div>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><label htmlFor={`em-${p.id}`} className={labelCls}>Highest entrance score possible (needed when entrance counts)</label>
                    <input id={`em-${p.id}`} name="entrance_max" type="number" min={1} step="any" defaultValue={r?.entrance_max ?? ""} className={inputCls} /></div>
                  <div><label htmlFor={`ml-${p.id}`} className={labelCls}>Lowest last-exam marks for everyone (percent)</label>
                    <input id={`ml-${p.id}`} name="min_last_exam" type="number" min={0} max={100} step="any" defaultValue={r?.min_last_exam ?? ""} className={inputCls} /></div>
                </div>
                <div>
                  <p className={labelCls}>Lowest last-exam marks by category (percent, leave empty to use the one above)</p>
                  <div className="grid gap-3 sm:grid-cols-5">
                    {CATEGORIES.map(([k, l]) => (
                      <div key={k}><label htmlFor={`mc_${k}-${p.id}`} className="mb-1 block text-[12px] text-cx-muted">{l}</label>
                        <input id={`mc_${k}-${p.id}`} name={`min_${k}`} type="number" min={0} max={100} step="any" defaultValue={r?.min_by_category?.[k] ?? ""} className={inputCls} /></div>
                    ))}
                  </div>
                </div>
                <div className="grid gap-1.5 text-[13.5px] text-cx-text">
                  <label className="flex items-center gap-2"><input type="checkbox" name="only_verified" defaultChecked={r?.only_verified ?? true} className="h-4 w-4 accent-cx-text" /> Only applications the office has checked</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="needs_fee" defaultChecked={r?.needs_fee ?? true} className="h-4 w-4 accent-cx-text" /> Only applications whose fee is paid</label>
                  <label className="flex items-center gap-2"><input type="checkbox" name="needs_docs" defaultChecked={r?.needs_docs ?? false} className="h-4 w-4 accent-cx-text" /> Only applications whose documents are approved</label>
                </div>
                <div>
                  <p className={labelCls}>If two applicants have the same score, choose in this order</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {Array.from({ length: TIE_LINES }, (_, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="w-5 text-[13px] text-cx-muted">{i + 1}.</span>
                        <select name={`tie_${i}`} aria-label={`Tie-break ${i + 1}`} defaultValue={ties[i] ?? ""} className={inputCls}>
                          <option value="">None</option>{TIE_BREAKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
                {ctx.isHead && <Submit className={btnPrimary} pending="Saving">Save rule</Submit>}
              </fieldset>
            </ActionForm>
          </Section>
        );
      }) : <Section><Empty>Add programmes first (Set-up, Programmes).</Empty></Section>}
    </div>
  );
}
