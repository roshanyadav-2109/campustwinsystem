"use client";
import { startTransition, useActionState, useEffect } from "react";
import { RULE_LABEL, type Rules } from "@/lib/eligibility";
import { btnGhost, btnPrimary, inputCls, labelCls } from "@/components/ui";
import type { ActionResult } from "@/components/action-form";
import type { Preview } from "@/app/(app)/office/jobs/actions";

// The eligibility rules of a job. "Preview" shows how many students qualify and why the others do not (nothing is saved);
// "Save" stores the rules. Only these rule types exist (no gender or any personal attribute); the database refuses anything else.
export function DriveEligibility({ jobId, rules, flags, canEdit, save, preview }: {
  jobId: number; rules: Rules; flags: { key: string; label: string }[]; canEdit: boolean;
  save: (p: ActionResult, f: FormData) => Promise<ActionResult>; preview: (p: Preview, f: FormData) => Promise<Preview>;
}) {
  const [saved, runSave, saving] = useActionState(save, null);
  const [pv, runPreview, previewing] = useActionState(preview, null);
  useEffect(() => { if (saved?.ok) window.dispatchEvent(new CustomEvent("eternity:toast", { detail: saved.ok })); }, [saved]);
  const n = (k: keyof Rules) => (rules[k] == null ? "" : String(rules[k]));
  const l = (k: "programmes" | "branches" | "campuses" | "batch_years") => ((rules[k] as (string | number)[] | undefined) ?? []).join(", ");
  return (
    <form className="space-y-3" onSubmit={(e) => {
      // by hand, not the form action prop, so the edited rules stay on screen after a Preview
      e.preventDefault();
      const sub = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const fd = new FormData(e.currentTarget);
      startTransition(() => (sub?.value === "save" ? runSave(fd) : runPreview(fd)));
    }}>
      <input type="hidden" name="id" value={jobId} />
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4">
        <div><label className={labelCls}>Minimum CGPA (0 to 10)</label><input name="min_cgpa" type="number" step="0.01" min={0} max={10} defaultValue={n("min_cgpa")} className={inputCls} /></div>
        <div><label className={labelCls}>Minimum 10th %</label><input name="min_tenth" type="number" step="0.01" min={0} max={100} defaultValue={n("min_tenth")} className={inputCls} /></div>
        <div><label className={labelCls}>Minimum 12th %</label><input name="min_twelfth" type="number" step="0.01" min={0} max={100} defaultValue={n("min_twelfth")} className={inputCls} /></div>
        <div><label className={labelCls}>Minimum diploma %</label><input name="min_diploma" type="number" step="0.01" min={0} max={100} defaultValue={n("min_diploma")} className={inputCls} /></div>
        <div><label className={labelCls}>Minimum graduation %</label><input name="min_ug_pct" type="number" step="0.01" min={0} max={100} defaultValue={n("min_ug_pct")} className={inputCls} /></div>
        <div><label className={labelCls}>Most active backlogs</label><input name="max_active_backlogs" type="number" min={0} max={99} defaultValue={n("max_active_backlogs")} className={inputCls} /></div>
        <div><label className={labelCls}>Most backlogs in history</label><input name="max_history_backlogs" type="number" min={0} max={99} defaultValue={n("max_history_backlogs")} className={inputCls} /></div>
        <div><label className={labelCls}>Longest study gap (months)</label><input name="max_gap_months" type="number" min={0} max={240} defaultValue={n("max_gap_months")} className={inputCls} /></div>
        <div className="sm:col-span-2"><label className={labelCls}>Programmes (comma separated; empty = all)</label><input name="programmes" defaultValue={l("programmes")} className={inputCls} placeholder="B.Tech, M.Tech" /></div>
        <div className="sm:col-span-2"><label className={labelCls}>Branches</label><input name="branches" defaultValue={l("branches")} className={inputCls} placeholder="CSE, ECE" /></div>
        <div><label className={labelCls}>Batches (passing year)</label><input name="batch_years" defaultValue={l("batch_years")} className={inputCls} placeholder="2026" /></div>
        <div><label className={labelCls}>Campuses</label><input name="campuses" defaultValue={l("campuses")} className={inputCls} /></div>
        <div className="sm:col-span-2"><label className={labelCls}>Students must have these flags</label>
          {flags.length ? (
            <div className="flex flex-wrap gap-3 pt-1 text-[13px]">
              {flags.map((x) => (
                <label key={x.key} className="flex items-center gap-1.5"><input type="checkbox" name="flags" value={x.key} defaultChecked={(rules.flags ?? []).includes(x.key)} /> {x.label}</label>
              ))}
            </div>
          ) : <p className="pt-1 text-[12.5px] text-cx-muted">No flags yet (Jobs page, Student flags).</p>}
        </div>
        <label className="flex items-center gap-2 text-[13px] sm:col-span-2"><input type="checkbox" name="twelfth_or_diploma" defaultChecked={!!rules.twelfth_or_diploma} /> The 12th minimum can be met by a diploma</label>
        <label className="flex items-center gap-2 text-[13px] sm:col-span-2"><input type="checkbox" name="apply_policy" defaultChecked={!!rules.apply_policy} /> Apply the placement policy (placed students only when the policy allows)</label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <button value="preview" disabled={previewing} className={btnGhost}>{previewing ? "Checking" : "Preview"}</button>}
        {canEdit && <button value="save" disabled={saving} className={btnPrimary}>{saving ? "Saving" : "Save rules"}</button>}
        {saved?.error && <p role="alert" className="text-[13px] text-cx-bad">{saved.error}</p>}
      </div>
      {pv?.error && <p role="alert" className="text-[13px] text-cx-bad">{pv.error}</p>}
      {pv && !pv.error && (
        <div className="rounded-md border border-cx-line bg-cx-raised p-3 text-[13px]">
          <p className="font-medium text-cx-text">{pv.eligible} of {pv.total} students qualify; {pv.excluded} do not.</p>
          {pv.by_rule && Object.keys(pv.by_rule).length > 0 && (
            <p className="mt-1 text-cx-text-2">{Object.entries(pv.by_rule).map(([k, v]) => `${RULE_LABEL[k] ?? k}: ${v}`).join(" · ")}</p>
          )}
          {!!pv.rows?.length && (
            <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-cx-line">
              {pv.rows.map((r) => (
                <li key={r.student_id} className="py-1.5"><span className="text-cx-text">{r.roll} {r.name}</span>
                  <span className="text-cx-muted"> · {[r.programme, r.branch, r.batch].filter(Boolean).join(" ")} · {r.failed.map((x) => RULE_LABEL[x] ?? x).join("; ")}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
