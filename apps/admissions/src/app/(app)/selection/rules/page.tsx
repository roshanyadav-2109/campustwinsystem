import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { MERIT_PARTS, TIE_BREAKS, type MeritRule } from "@/lib/selection";
import { CATEGORIES } from "@/lib/portal";
import { PageHeader, Section, Empty, Facts, Chip, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { saveRule } from "../actions";

export const metadata = { title: "Merit rules" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const TIE_LINES = 5;
const TIE = Object.fromEntries(TIE_BREAKS);
const HUE: Record<string, string> = { last_exam: "#3b63ea", entrance: "#6d3be8", test: "#f5a524", interview: "#16a765", gd: "#fb4766" };

// How each programme ranks its applicants: weights, lowest marks, what must be done first, and what breaks a tie. Heads edit; others read.
export default async function Rules() {
  const ctx = await requireOffice();
  const [{ data }, programmes] = await Promise.all([
    loose(ctx.db).from("merit_rule").select("*").eq("org_id", ctx.org.id),
    programmesOf(ctx),
  ]);
  const rules = new Map(((data ?? []) as MeritRule[]).map((r) => [r.programme_id, r]));
  return (
    <div>
      <PageHeader title="Merit rules" />
      {programmes.length ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {programmes.map((p) => {
            const r = rules.get(p.id);
            const ties = r?.tie_breaks ?? ["entrance", "last_exam", "older", "earlier_applied"];
            const w = (k: string) => Number((r as unknown as Record<string, number> | undefined)?.[k] ?? (k === "w_last_exam" ? 100 : 0));
            const parts = MERIT_PARTS.filter(([k]) => w(`w_${k}`) > 0);
            const byCategory = CATEGORIES.filter(([k]) => r?.min_by_category?.[k] != null);
            const must = r ? [r.only_verified && "Checked by office", r.needs_fee && "Fee paid", r.needs_docs && "Documents approved"].filter(Boolean) as string[] : [];
            const form = ctx.isHead && (
              <Panel button={r ? "Edit" : "Set rule"} title={p.name} label={`${r ? "Edit" : "Set"} rule of ${p.name}`} className={btnGhost} wide>
                <ActionForm action={saveRule} className="space-y-5">
                  <input type="hidden" name="programme_id" value={p.id} />
                  <fieldset>
                    <legend className={labelCls}>How much each part counts, out of 100<Req /></legend>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {MERIT_PARTS.map(([k, l]) => (
                        <div key={k}><label htmlFor={`w_${k}-${p.id}`} className="mb-1 block text-[12.5px] text-cx-muted">{l}</label>
                          <input id={`w_${k}-${p.id}`} name={`w_${k}`} type="number" min={0} max={100} step="any" required defaultValue={w(`w_${k}`)} className={inputCls} /></div>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><label htmlFor={`em-${p.id}`} className={labelCls}>Highest entrance score</label>
                      <input id={`em-${p.id}`} name="entrance_max" type="number" min={1} step="any" defaultValue={r?.entrance_max ?? ""} placeholder="Needed if entrance counts" className={inputCls} /></div>
                    <div><label htmlFor={`ml-${p.id}`} className={labelCls}>Lowest last-exam percent</label>
                      <input id={`ml-${p.id}`} name="min_last_exam" type="number" min={0} max={100} step="any" defaultValue={r?.min_last_exam ?? ""} className={inputCls} /></div>
                  </div>
                  <fieldset>
                    <legend className={labelCls}>Lowest percent by category (empty uses the one above)</legend>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {CATEGORIES.map(([k, l]) => (
                        <div key={k}><label htmlFor={`mc_${k}-${p.id}`} className="mb-1 block text-[12.5px] text-cx-muted">{l}</label>
                          <input id={`mc_${k}-${p.id}`} name={`min_${k}`} type="number" min={0} max={100} step="any" defaultValue={r?.min_by_category?.[k] ?? ""} className={inputCls} /></div>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="grid gap-2 text-[13.5px] text-cx-text">
                    <legend className={labelCls}>Rank only applications that are</legend>
                    <label className="flex items-center gap-2"><input type="checkbox" name="only_verified" defaultChecked={r?.only_verified ?? true} className="h-4 w-4 accent-[#2b4fd8]" /> Checked by the office</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="needs_fee" defaultChecked={r?.needs_fee ?? true} className="h-4 w-4 accent-[#2b4fd8]" /> Fee paid</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="needs_docs" defaultChecked={r?.needs_docs ?? false} className="h-4 w-4 accent-[#2b4fd8]" /> Documents approved</label>
                  </fieldset>
                  <fieldset>
                    <legend className={labelCls}>Same score, choose in this order</legend>
                    <div className="space-y-2">
                      {Array.from({ length: TIE_LINES }, (_, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <span className="w-5 text-[13px] text-cx-muted">{i + 1}.</span>
                          <select name={`tie_${i}`} aria-label={`Tie-break ${i + 1}`} defaultValue={ties[i] ?? ""} className={inputCls}>
                            <option value="">None</option>{TIE_BREAKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                  <Submit className={btnPrimary} pending="Saving">Save rule</Submit>
                </ActionForm>
              </Panel>
            );
            return (
              <Section key={p.id} title={p.name} right={<>{!r && <Chip tone="warn">No rule yet</Chip>}{form}</>}>
                {r ? (
                  <>
                    <div className="flex h-3 overflow-hidden rounded-full bg-[#eef1f7]" role="img" aria-label={parts.map(([k, l]) => `${l} ${w(`w_${k}`)}%`).join(", ")}>
                      {parts.map(([k]) => <span key={k} style={{ width: `${w(`w_${k}`)}%`, background: HUE[k] }} />)}
                    </div>
                    <ul className="mb-4 mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                      {parts.map(([k, l]) => <li key={k} className="flex items-center gap-2"><span aria-hidden="true" className="h-[9px] w-[9px] rounded-full" style={{ background: HUE[k] }} />{l}<b className="font-semibold tabular-nums">{w(`w_${k}`)}%</b></li>)}
                    </ul>
                    <Facts rows={[
                      ...(r.entrance_max != null ? [["Highest entrance score", r.entrance_max] as [React.ReactNode, React.ReactNode]] : []),
                      ["Lowest last-exam marks", r.min_last_exam != null ? `${r.min_last_exam}%` : "No limit"],
                      ...byCategory.map(([k, l]): [React.ReactNode, React.ReactNode] => [`Lowest for ${l}`, `${r.min_by_category[k]}%`]),
                      ["Ranked only if", must.length ? <span className="flex flex-wrap justify-end gap-1.5">{must.map((m) => <Chip key={m} tone="ok">{m}</Chip>)}</span> : "Any application"],
                      ["If scores are equal", ties.length ? <ol>{ties.map((t, i) => <li key={t}>{i + 1}. {TIE[t] ?? t}</li>)}</ol> : "No order"],
                    ]} />
                  </>
                ) : <p className="text-[13.5px] text-cx-muted">Merit rounds need a rule</p>}
              </Section>
            );
          })}
        </div>
      ) : <Section><Empty>Add programmes first</Empty></Section>}
    </div>
  );
}
