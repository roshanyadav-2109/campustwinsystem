import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { CYCLE_LABEL, ratingLabel } from "@/lib/recruit";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deleteGoal, saveGoal, saveSelfReview } from "../../actions";

export const metadata = { title: "My appraisal" };

type Goal = { id: number; title: string; detail: string | null; target: string | null; weight: number; self_score: number | null; self_comment: string | null; form_item_id: number | null };

export default async function MyAppraisal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  if (!ctx.employeeId) redirect("/home");
  const db = loose(ctx.db);
  const { data: all } = await db.rpc("my_reviews", { p_org: ctx.org.id });
  const m = ((all ?? []) as { cycle_id: number; name: string; stage: string; scale_max: number; labels: string[] | null; period_start: string; period_end: string;
    self_at: string | null; self_rating: number | null; self_comment: string | null; final: boolean; final_rating: number | null; final_comment: string | null;
    mgr_rating: number | null; mgr_comment: string | null; letter_id: number | null }[]).find((x) => x.cycle_id === Number(id));
  if (!m) notFound();
  const [{ data: goals }, { data: ratings }] = await Promise.all([
    db.from("goal").select("id, title, detail, target, weight, self_score, self_comment, form_item_id").eq("cycle_id", m.cycle_id).eq("employee_id", ctx.employeeId).order("id"),
    m.final ? db.from("goal_rating").select("goal_id, manager_score, manager_comment") : Promise.resolve({ data: [] }),
  ]);
  const gs = (goals ?? []) as Goal[];
  const rt = new Map<number, { manager_score: number | null; manager_comment: string | null }>((ratings ?? []).map((r: { goal_id: number; manager_score: number | null; manager_comment: string | null }) => [r.goal_id, r]));
  const total = gs.reduce((n, g) => n + Number(g.weight), 0);
  const scale = Array.from({ length: m.scale_max }, (_, i) => i + 1);
  const submitted = !!m.self_at;

  return (
    <div className="max-w-[820px]">
      <PageHeader title={m.name} sub={`${fmtDate(m.period_start)} to ${fmtDate(m.period_end)} · ${CYCLE_LABEL[m.stage]}`}>
        <Link href="/appraisal" className={btnGhost}>Back</Link>
      </PageHeader>
      <div className="space-y-4">
        {m.final && (
          <Section title="Your result">
            <p className="text-[22px] font-semibold text-cx-text">{m.final_rating != null ? `${m.final_rating} of ${m.scale_max}` : "Not rated"}</p>
            {m.final_rating != null && ratingLabel(m.labels, m.final_rating) && <p className="text-[14px] text-cx-text-2">{ratingLabel(m.labels, m.final_rating)}</p>}
            {m.final_comment && <p className="mt-2 whitespace-pre-line text-[13.5px] text-cx-text-2">{m.final_comment}</p>}
            {m.mgr_comment && <p className="mt-2 text-[13px] text-cx-muted">Manager&apos;s comment: {m.mgr_comment}</p>}
            {m.letter_id && <p className="mt-3 text-[13px]"><Link href={`/print/letter/${m.letter_id}`} className="text-cx-link hover:underline">Open your appraisal letter</Link></p>}
          </Section>
        )}

        <Section title="Goals" desc={`Weights add up to ${total} of 100.`}>
          {gs.length ? (
            <ul className="divide-y divide-cx-line">
              {gs.map((g) => (
                <li key={g.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-cx-text">{g.title} <span className="font-normal text-cx-muted">· weight {g.weight}</span></p>
                    {(g.detail || g.target) && <p className="text-[12.5px] text-cx-muted">{[g.detail, g.target ? `Target: ${g.target}` : null].filter(Boolean).join(" · ")}</p>}
                    {m.final && rt.get(g.id) && <p className="text-[12.5px] text-cx-text-2">Manager: {rt.get(g.id)?.manager_score ?? "-"}{rt.get(g.id)?.manager_comment ? `. ${rt.get(g.id)?.manager_comment}` : ""}</p>}
                  </div>
                  {m.stage === "goals" && !g.form_item_id && <ActionForm action={deleteGoal}><input type="hidden" name="id" value={g.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                </li>
              ))}
            </ul>
          ) : <Empty>No goals yet.</Empty>}
          {m.stage === "goals" && (
            <ActionForm action={saveGoal} reset className="mt-4 grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-[1fr_110px_auto] sm:items-end">
              <input type="hidden" name="cycle_id" value={m.cycle_id} /><input type="hidden" name="employee_id" value={ctx.employeeId} />
              <div><label htmlFor="g-t" className={labelCls}>Goal</label><input id="g-t" name="title" required maxLength={200} className={inputCls} /></div>
              <div><label htmlFor="g-w" className={labelCls}>Weight (0 to 100)</label><input id="g-w" name="weight" type="number" min={0} max={100} required className={inputCls} /></div>
              <Submit className={btnGhost} pending="Adding">Add</Submit>
              <div className="sm:col-span-3"><label htmlFor="g-g" className={labelCls}>Target or measure (optional)</label><input id="g-g" name="target" maxLength={300} className={inputCls} /></div>
            </ActionForm>
          )}
        </Section>

        {(m.stage === "self" || submitted) && (
          <Section title="Self review" desc={submitted ? "You have submitted your self review." : "Score each goal and give an overall rating. You cannot change it after you submit."}>
            <ActionForm action={saveSelfReview} className="space-y-4">
              <input type="hidden" name="cycle_id" value={m.cycle_id} />
              {gs.map((g) => (
                <div key={g.id} className="grid gap-2 sm:grid-cols-[1fr_120px]">
                  <div className="sm:col-span-2"><p className="text-[13.5px] font-medium text-cx-text">{g.title}</p>{g.detail && <p className="text-[12.5px] text-cx-muted">{g.detail}</p>}</div>
                  <div><label htmlFor={`sc-${g.id}`} className={labelCls}>Your comment</label><input id={`sc-${g.id}`} name={`comment_${g.id}`} maxLength={1000} defaultValue={g.self_comment ?? ""} disabled={submitted} className={inputCls} /></div>
                  <div><label htmlFor={`ss-${g.id}`} className={labelCls}>Score</label>
                    <select id={`ss-${g.id}`} name={`score_${g.id}`} defaultValue={g.self_score ?? ""} disabled={submitted} className={inputCls}><option value="">-</option>{scale.map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
                </div>
              ))}
              <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                <div><label htmlFor="sr-r" className={labelCls}>Overall rating</label>
                  <select id="sr-r" name="rating" defaultValue={m.self_rating ?? ""} disabled={submitted} className={inputCls}><option value="">-</option>{scale.map((n) => <option key={n} value={n}>{n}{ratingLabel(m.labels, n) ? `, ${ratingLabel(m.labels, n)}` : ""}</option>)}</select></div>
                <div><label htmlFor="sr-c" className={labelCls}>Overall comment</label><textarea id="sr-c" name="comment" rows={3} maxLength={3000} defaultValue={m.self_comment ?? ""} disabled={submitted} className={inputCls} /></div>
              </div>
              {!submitted && (
                <div className="flex gap-2">
                  <button type="submit" name="intent" value="draft" className={btnGhost}>Save draft</button>
                  <button type="submit" name="intent" value="submit" className={btnPrimary}>Submit</button>
                </div>
              )}
            </ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
