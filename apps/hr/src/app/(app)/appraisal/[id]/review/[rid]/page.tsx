import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { CYCLE_LABEL, ratingLabel } from "@/lib/recruit";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { deleteGoal, saveGoal, saveManagerReview } from "../../../actions";

export const metadata = { title: "Review" };

type Goal = { id: number; title: string; detail: string | null; target: string | null; weight: number; self_score: number | null; self_comment: string | null; form_item_id: number | null };

// A manager's review of one person. Row security lets only the person's reviewers (and HR) open it.
export default async function ReviewPage({ params }: { params: Promise<{ id: string; rid: string }> }) {
  const { id, rid } = await params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(rid)) notFound();
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: r } = await db.from("review").select("*").eq("org_id", ctx.org.id).eq("id", Number(rid)).eq("cycle_id", Number(id)).maybeSingle();
  if (!r) notFound();
  const [{ data: c }, { data: e }, { data: goals }, { data: ratings }] = await Promise.all([
    db.from("review_cycle").select("*").eq("id", r.cycle_id).maybeSingle(),
    db.from("employee").select("full_name, code").eq("id", r.employee_id).maybeSingle(),
    db.from("goal").select("id, title, detail, target, weight, self_score, self_comment, form_item_id").eq("cycle_id", r.cycle_id).eq("employee_id", r.employee_id).order("id"),
    db.from("goal_rating").select("goal_id, manager_score, manager_comment"),
  ]);
  if (!c) notFound();
  const gs = (goals ?? []) as Goal[];
  const rt = new Map<number, { manager_score: number | null; manager_comment: string | null }>((ratings ?? []).map((x: { goal_id: number; manager_score: number | null; manager_comment: string | null }) => [x.goal_id, x]));
  const scale = Array.from({ length: c.scale_max }, (_, i) => i + 1);
  const first = r.reviewer_id === ctx.employeeId;
  const second = !first && r.reviewer2_id === ctx.employeeId;
  const open = c.stage === "manager" && r.status === "open";
  const total = gs.reduce((n, g) => n + Number(g.weight), 0);

  return (
    <div className="max-w-[820px]">
      <PageHeader face={e?.id ?? null} title={e?.full_name ?? "Staff member"} sub={`${c.name}, ${CYCLE_LABEL[c.stage]}`}>
        <Link href="/appraisal" className={btnGhost}>Back</Link>
      </PageHeader>
      <div className="space-y-4">
        <Section title="Goals" desc={`Weights add up to ${total} of 100.`}>
          {gs.length ? (
            <ul className="divide-y divide-cx-line">
              {gs.map((g) => (
                <li key={g.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-cx-text">{g.title}<span className="font-normal text-cx-muted">, weight {g.weight}</span></p>
                    {g.detail && <p className="text-[12.5px] text-cx-muted">{g.detail}</p>}
                    {g.target && <p className="text-[12.5px] text-cx-muted">Target: {g.target}</p>}
                    {g.self_score != null && <p className="text-[12.5px] text-cx-text-2">Self: {g.self_score}{g.self_comment ? `. ${g.self_comment}` : ""}</p>}
                  </div>
                  {c.stage === "goals" && first && !g.form_item_id && <ActionForm action={deleteGoal}><input type="hidden" name="id" value={g.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                </li>
              ))}
            </ul>
          ) : <Empty>No goals have been set.</Empty>}
          {c.stage === "goals" && first && (
            <ActionForm action={saveGoal} reset className="mt-4 grid gap-3 border-t border-cx-line pt-4 sm:grid-cols-[1fr_110px_auto] sm:items-end">
              <input type="hidden" name="cycle_id" value={r.cycle_id} /><input type="hidden" name="employee_id" value={r.employee_id} />
              <div><label htmlFor="g-t" className={labelCls}>Add a goal</label><input id="g-t" name="title" required maxLength={200} className={inputCls} /></div>
              <div><label htmlFor="g-w" className={labelCls}>Weight</label><input id="g-w" name="weight" type="number" min={0} max={100} required className={inputCls} /></div>
              <Submit className={btnGhost} pending="Adding">Add</Submit>
            </ActionForm>
          )}
        </Section>

        <Section title="Their overall view">
          <p className="text-[13.5px] text-cx-text-2">{r.self_at ? <>Self rating <b className="text-cx-text">{r.self_rating ?? "-"}</b> of {c.scale_max}.{r.self_comment ? ` ${r.self_comment}` : ""}</> : "Their self review is not sent yet."}</p>
        </Section>

        {(first || second) && (
          <Section title={second ? "Second review" : "Your review"} desc={r.status === "final" ? "This review is final." : open ? undefined : "This opens once the self reviews are done."}>
            {second && !r.mgr_at ? <p className="text-[13.5px] text-cx-muted">The manager has not reviewed yet.</p> : (
              <ActionForm action={saveManagerReview} className="space-y-4">
                <input type="hidden" name="review_id" value={r.id} />
                {second && <input type="hidden" name="second" value="1" />}
                {first && gs.map((g) => (
                  <div key={g.id} className="grid gap-2 sm:grid-cols-[1fr_120px]">
                    <div className="sm:col-span-2 text-[13.5px] font-medium text-cx-text">{g.title}</div>
                    <div><label htmlFor={`mc-${g.id}`} className={labelCls}>Comment</label><input id={`mc-${g.id}`} name={`comment_${g.id}`} maxLength={1000} defaultValue={rt.get(g.id)?.manager_comment ?? ""} disabled={!open} className={inputCls} /></div>
                    <div><label htmlFor={`ms-${g.id}`} className={labelCls}>Score</label>
                      <select id={`ms-${g.id}`} name={`score_${g.id}`} defaultValue={rt.get(g.id)?.manager_score ?? ""} disabled={!open} className={inputCls}><option value="">-</option>{scale.map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
                  </div>
                ))}
                <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                  <div><label htmlFor="mr-r" className={labelCls}>Overall rating</label>
                    <select id="mr-r" name="rating" required defaultValue={(second ? r.rev2_rating : r.mgr_rating) ?? ""} disabled={!open} className={inputCls}><option value="">-</option>{scale.map((n) => <option key={n} value={n}>{n}{ratingLabel(c.rating_labels, n) ? `, ${ratingLabel(c.rating_labels, n)}` : ""}</option>)}</select></div>
                  <div><label htmlFor="mr-c" className={labelCls}>Overall comment</label><textarea id="mr-c" name="comment" rows={3} maxLength={3000} defaultValue={(second ? r.rev2_comment : r.mgr_comment) ?? ""} disabled={!open} className={inputCls} /></div>
                </div>
                {open && <Submit className={btnPrimary}>Save review</Submit>}
              </ActionForm>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}
