import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEditor } from "@/lib/editor";
import { loose } from "@/lib/loose";
import { CYCLE_LABEL, CYCLE_STAGES, ratingLabel } from "@/lib/recruit";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Status, inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { calibrateReview, issueAppraisalLetters, setCycleStage, setReviewers, startReviews } from "../actions";
import { CycleForm } from "../cycle-form";

export const metadata = { title: "Appraisal cycle" };

type Rv = {
  id: number; employee_id: number; reviewer_id: number | null; reviewer2_id: number | null; status: string; self_rating: number | null; self_at: string | null;
  mgr_rating: number | null; mgr_at: string | null; rev2_rating: number | null; final_rating: number | null; final_comment: string | null; calibration_note: string | null; letter_id: number | null;
};

export default async function CyclePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await requireEditor();
  const db = loose(ctx.db);
  const { data: c } = await db.from("review_cycle").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!c) notFound();
  const [{ data }, { data: people }, { data: tpl }, { data: forms }] = await Promise.all([
    db.from("review").select("*").eq("cycle_id", c.id).order("id").limit(2000),
    db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).order("full_name").limit(2500),
    db.from("letter_template").select("id, name").eq("org_id", ctx.org.id).eq("kind", "appraisal").eq("active", true),
    db.from("appraisal_form").select("id, name").eq("org_id", ctx.org.id).order("name").limit(100),
  ]);
  const { data: notes } = await db.from("review_calibration").select("review_id, note").eq("cycle_id", c.id);
  const noteOf = new Map<number, string | null>(((notes ?? []) as { review_id: number; note: string | null }[]).map((n) => [n.review_id, n.note]));
  const rows = ((data ?? []) as Rv[]).map((r) => ({ ...r, calibration_note: noteOf.get(r.id) ?? null }));
  const name = new Map<number, string>((people ?? []).map((p: { id: number; full_name: string; code: string }) => [p.id, `${p.full_name} (${p.code})`]));
  const stageIdx = CYCLE_STAGES.findIndex(([k]) => k === c.stage);
  const next = CYCLE_STAGES[stageIdx + 1];
  const dist = new Map<number, number>();
  for (const r of rows) if (r.final_rating != null) dist.set(Math.round(r.final_rating), (dist.get(Math.round(r.final_rating)) ?? 0) + 1);
  const mgrDist = new Map<number, number>();
  for (const r of rows) if (r.mgr_rating != null) mgrDist.set(Math.round(r.mgr_rating), (mgrDist.get(Math.round(r.mgr_rating)) ?? 0) + 1);
  const labels = c.rating_labels as string[] | null;
  const canCalibrate = c.stage === "calibration" || c.stage === "manager";

  return (
    <div>
      <PageHeader title={c.name} sub={<>Stage: <Status tone={c.stage === "closed" ? "off" : "ok"}>{CYCLE_LABEL[c.stage]}</Status></>}>
        <Link href="/appraisal" className={btnGhost}>All cycles</Link>
        {c.stage !== "closed" && <ActionForm action={startReviews}><input type="hidden" name="id" value={c.id} /><Submit className={btnGhost} pending="Adding">Add people to the cycle</Submit></ActionForm>}
        {next && (
          <ActionForm action={setCycleStage}>
            <input type="hidden" name="id" value={c.id} /><input type="hidden" name="stage" value={next[0]} />
            <Submit className={btnPrimary} pending="Moving">Move to: {next[1]}</Submit>
          </ActionForm>
        )}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="People" value={rows.length} />
        <Kpi label="Self review sent" value={rows.filter((r) => r.self_at).length} />
        <Kpi label="Manager review done" value={rows.filter((r) => r.mgr_at).length} />
        <Kpi label="Final" value={rows.filter((r) => r.status === "final").length} />
      </div>

      {rows.some((r) => r.mgr_rating != null) && (
        <Section title="Spread of ratings" desc="Manager ratings and final ratings side by side, to see where calibration is needed.">
          <div className="flex flex-wrap gap-x-8 gap-y-2 text-[13.5px]">
            {Array.from({ length: c.scale_max }, (_, i) => i + 1).map((n) => (
              <div key={n} className="min-w-[110px]">
                <p className="text-cx-muted">{n}{ratingLabel(labels, n) ? `, ${ratingLabel(labels, n)}` : ""}</p>
                <p className="tabular-nums text-cx-text">Manager {mgrDist.get(n) ?? 0} · Final {dist.get(n) ?? 0}</p>
              </div>
            ))}
          </div>
        </Section>
      )}

      <div className="mt-4">
        <Section title="People" flush>
          {rows.length ? (
            <ul className="divide-y divide-cx-line">
              {rows.map((r) => (
                <li key={r.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px] font-medium text-cx-text">{name.get(r.employee_id) ?? "Employee"}</p>
                    <p className="text-[13px] text-cx-text-2">
                      Self {r.self_rating ?? "-"} · Manager {r.mgr_rating ?? "-"}{c.use_reviewer ? ` · Second ${r.rev2_rating ?? "-"}` : ""} · <b className="font-semibold text-cx-text">Final {r.final_rating ?? "-"}</b>
                    </p>
                  </div>
                  <details className="mt-1.5">
                    <summary className="cursor-pointer text-[13px] text-cx-link">Reviewers and final rating</summary>
                    <div className="mt-3 grid gap-4 lg:grid-cols-2">
                      <ActionForm action={setReviewers} className="space-y-2">
                        <input type="hidden" name="review_id" value={r.id} />
                        <div><label htmlFor={`rv1-${r.id}`} className={labelCls}>Reviewer</label>
                          <select id={`rv1-${r.id}`} name="reviewer_id" defaultValue={r.reviewer_id ?? ""} className={inputCls}><option value="">None</option>{(people ?? []).map((p: { id: number; full_name: string }) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></div>
                        {c.use_reviewer && <div><label htmlFor={`rv2-${r.id}`} className={labelCls}>Second reviewer</label>
                          <select id={`rv2-${r.id}`} name="reviewer2_id" defaultValue={r.reviewer2_id ?? ""} className={inputCls}><option value="">None</option>{(people ?? []).map((p: { id: number; full_name: string }) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></div>}
                        <Submit className={btnGhost} pending="Saving">Save reviewers</Submit>
                      </ActionForm>
                      {canCalibrate && r.status === "open" && (
                        <ActionForm action={calibrateReview} className="space-y-2">
                          <input type="hidden" name="review_id" value={r.id} />
                          <div className="grid grid-cols-2 gap-2">
                            <div><label htmlFor={`fr-${r.id}`} className={labelCls}>Final rating (1 to {c.scale_max})</label><input id={`fr-${r.id}`} name="final" type="number" min={1} max={c.scale_max} step="0.5" defaultValue={r.final_rating ?? r.mgr_rating ?? ""} className={inputCls} /></div>
                          </div>
                          <div><label htmlFor={`fc-${r.id}`} className={labelCls}>Comment for the employee</label><input id={`fc-${r.id}`} name="final_comment" maxLength={2000} defaultValue={r.final_comment ?? ""} className={inputCls} /></div>
                          <div><label htmlFor={`fn-${r.id}`} className={labelCls}>Calibration note (HR only)</label><input id={`fn-${r.id}`} name="note" maxLength={1000} defaultValue={r.calibration_note ?? ""} className={inputCls} /></div>
                          <Submit className={btnGhost} pending="Saving">Save final rating</Submit>
                        </ActionForm>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          ) : <Empty>No one is in this cycle yet. Use &quot;Add people to the cycle&quot;.</Empty>}
        </Section>
      </div>

      {c.stage === "closed" && (
        <div className="mt-4">
          <Section title="Final letters" desc="One letter per rated person, kept in their letters tab. Run it again if more than 150 are waiting.">
            {(tpl ?? []).length ? (
              <ActionForm action={issueAppraisalLetters} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="cycle_id" value={c.id} />
                <div><label htmlFor="al-t" className={labelCls}>Letter</label><select required id="al-t" name="template_id" className={inputCls}>{(tpl ?? []).map((t: { id: number; name: string }) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
                <Submit className={btnPrimary} pending="Making letters">Make the letters</Submit>
                <span className="pb-2 text-[13px] text-cx-muted">{rows.filter((r) => r.letter_id).length} made so far</span>
              </ActionForm>
            ) : <p className="text-[13.5px] text-cx-muted">No appraisal letter template. Add the standard templates in Hiring settings.</p>}
          </Section>
        </div>
      )}

      {c.stage !== "closed" && (
        <div className="mt-4"><Section title="Cycle settings"><CycleForm c={c} forms={(forms ?? []) as { id: number; name: string }[]} /></Section></div>
      )}
    </div>
  );
}
