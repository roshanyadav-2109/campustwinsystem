import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { TEMPLATES, ruleText } from "@/lib/statute";
import { PageHeader, Section, Table, td, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { installTemplate, saveRule, saveRetention } from "./actions";

export const metadata = { title: "Statutory workflows" };
export const dynamic = "force-dynamic";

type Wf = { id: number; template_key: string | null; name: string; confidential: boolean };
type Rule = { template_key: string; step_key: string; days: number | null; kind: string; verified: boolean; enabled: boolean; effective_from: string; source_note: string | null };
type Step = { workflow_id: number; step_key: string; name: string; ord: number };

export default async function Statutory() {
  const { db, org } = await requireAdmin();
  const l = loose(db);
  const [{ data: wf }, { data: rules }, { data: steps }, { data: cs }] = await Promise.all([
    l.from("workflow").select("id, template_key, name, confidential").eq("org_id", org.id),
    l.from("statute_rule").select("template_key, step_key, days, kind, verified, enabled, effective_from, source_note").eq("org_id", org.id).order("effective_from", { ascending: false }),
    l.from("workflow_step").select("workflow_id, step_key, name, ord").eq("org_id", org.id).order("ord"),
    l.from("case_setting").select("retention_years").eq("org_id", org.id).maybeSingle(),
  ]);
  const installed = new Map(((wf ?? []) as Wf[]).map((w) => [w.template_key, w]));
  const all = (rules ?? []) as Rule[];
  const current = (t: string, s: string) => all.find((r) => r.template_key === t && r.step_key === s && r.effective_from <= new Date().toISOString().slice(0, 10));
  return (
    <div>
      <PageHeader title="Statutory workflows" sub="Grievance committees, appeals and confidential cases." />
      <p className="mb-4 max-w-3xl rounded-md border border-cx-line bg-cx-raised px-4 py-2.5 text-[13.5px] text-cx-text-2">
        Every timeline below is a starting default and is marked not verified. Check it against the regulation or Act that applies to your institution, edit it, then tick Verified. Eternity does not give legal advice.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {TEMPLATES.map((t) => {
          const w = installed.get(t.key);
          const ws = ((steps ?? []) as Step[]).filter((s) => w && s.workflow_id === w.id);
          const extra = all.filter((r) => r.template_key === t.key && !ws.some((s) => s.step_key === r.step_key));
          return (
            <Section key={t.key} title={t.name} desc={t.blurb}
              right={w ? <Status tone="ok">Installed</Status> : <ActionForm action={installTemplate}><input type="hidden" name="key" value={t.key} /><Submit className={btnPrimary}>Install</Submit></ActionForm>}>
              {w ? (
                <div className="space-y-3">
                  <Table head={[{ label: "Step" }, { label: "Timeline" }, { label: "Status" }]}>
                    {[...ws.map((s) => ({ k: s.step_key, n: s.name })), ...extra.filter((e, i, a) => a.findIndex((x) => x.step_key === e.step_key) === i).map((e) => ({ k: e.step_key, n: e.step_key === "fir_marker" ? "FIR marker (checklist)" : "Filing limit (warning only)" }))].map((s) => {
                      const r = current(t.key, s.k);
                      if (!r && !extra.some((e) => e.step_key === s.k)) return null;
                      return (
                        <tr key={s.k} className="border-b border-cx-line last:border-0">
                          <td className={td}>{s.n}</td>
                          <td className={td}>{r ? (r.enabled ? ruleText(r.days, r.kind) : "Off") : ""}</td>
                          <td className={td}>{r && <Status tone={r.verified ? "ok" : "warn"}>{r.verified ? "Verified" : "Not verified"}</Status>}{r && <span className="ml-1 text-[12px] text-cx-faint">as of {fmtDate(r.effective_from)}</span>}</td>
                        </tr>
                      );
                    })}
                  </Table>
                  <details><summary className="cursor-pointer text-[13px] text-cx-link">Edit a timeline</summary>
                    <ActionForm action={saveRule} className="mt-2 grid gap-2 sm:grid-cols-2">
                      <input type="hidden" name="template" value={t.key} />
                      <div><label className={labelCls} htmlFor={`s${t.key}`}>Step</label>
                        <select id={`s${t.key}`} name="step" className={inputCls}>{all.filter((r, i, a) => r.template_key === t.key && a.findIndex((x) => x.template_key === t.key && x.step_key === r.step_key) === i).map((r) => <option key={r.step_key} value={r.step_key}>{r.step_key.replace(/_/g, " ")}</option>)}</select></div>
                      <div><label className={labelCls} htmlFor={`d${t.key}`}>Days</label><input id={`d${t.key}`} name="days" type="number" min={0} className={inputCls} /></div>
                      <div><label className={labelCls} htmlFor={`k${t.key}`}>Counted as</label><select id={`k${t.key}`} name="kind" className={inputCls}><option value="calendar">Calendar days</option><option value="working">Working days (Mon to Fri)</option></select></div>
                      <div><label className={labelCls} htmlFor={`o${t.key}`}>Source</label><input id={`o${t.key}`} name="source" maxLength={500} placeholder="Regulation, section, date checked" className={inputCls} /></div>
                      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="enabled" defaultChecked className="h-4 w-4 accent-cx-text" />Applies</label>
                      <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="verified" className="h-4 w-4 accent-cx-text" />I have verified this against the source</label>
                      <div className="sm:col-span-2"><Submit className={btnGhost}>Save timeline</Submit></div>
                    </ActionForm></details>
                </div>
              ) : <p className="text-[13px] text-cx-muted">{t.confidential ? "Cases are confidential: only the committee and people it names can open them." : "Visible to the help desk team and the committee."}</p>}
            </Section>
          );
        })}
      </div>
      <div className="mt-4 max-w-xl"><Section title="Keeping closed cases" desc="After this many years a closed statutory or confidential case is blanked (names and text); its dates, stages and outcomes stay for reports. Cases are never deleted.">
        <ActionForm action={saveRetention} className="flex items-end gap-2">
          <div><label className={labelCls} htmlFor="years">Years</label><input id="years" name="years" type="number" min={1} max={30} defaultValue={cs?.retention_years ?? 5} className={inputCls} /></div>
          <Submit className={btnGhost}>Save</Submit>
        </ActionForm></Section></div>
    </div>
  );
}
