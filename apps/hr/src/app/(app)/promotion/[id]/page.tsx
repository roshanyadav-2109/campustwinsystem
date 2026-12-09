import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate } from "@/lib/format";
import { PROMO_STATUS, PROMO_TONE } from "@/lib/recruit";
import { PageHeader, Section, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { EvidenceUpload } from "./evidence-upload";
import { assignCommittee, decideReview, recordOutcome, removeEvidence, removeMember, saveClaims, sendToCommittee, withdrawCase } from "../actions";

export const metadata = { title: "Promotion file" };

type Sec = { key: string; title: string; kind: "score" | "narrative"; min?: number | null; max?: number | null };
type Review = { id: number; stage_no: number; reviewer_id: number; decision: string; comment: string | null; scores: Record<string, number>; decided_at: string | null };

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data: c } = await db.from("promotion_case").select("*").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  if (!c) notFound();
  const { data: hrFlag } = await db.rpc("can_edit_records", { p_org: ctx.org.id });
  const hr = hrFlag === true;
  const mine = ctx.employeeId === c.employee_id;
  const sections = (c.snapshot.sections ?? []) as Sec[];
  const rules = (c.snapshot.rules ?? []) as string[];
  const stages = (c.snapshot.stages ?? []) as { name: string }[];
  const claims = (c.claims ?? {}) as Record<string, { score?: number | null; text?: string }>;
  const checks = (c.rule_checks ?? {}) as Record<string, boolean>;
  const editable = c.status === "draft" && (mine || hr);

  const [{ data: ev }, { data: revs }, { data: emp }] = await Promise.all([
    db.from("promotion_evidence").select("id, section_key, title, content_type, size_bytes, created_at").eq("case_id", c.id).order("id"),
    db.from("promotion_review").select("id, stage_no, reviewer_id, decision, comment, scores, decided_at").eq("case_id", c.id).order("stage_no"),
    db.from("employee").select("full_name, code").eq("id", c.employee_id).maybeSingle(),
  ]);
  const reviews = (revs ?? []) as Review[];
  const myReviews = reviews.filter((r) => r.reviewer_id === ctx.employeeId);
  let people: { id: number; full_name: string; code: string }[] = [];
  let designations: { id: number; name: string }[] = [];
  if (hr) {
    const [p, d] = await Promise.all([
      db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500),
      db.from("designation").select("id, name").eq("org_id", ctx.org.id).order("name"),
    ]);
    people = p.data ?? [];
    designations = d.data ?? [];
  }
  const pname = new Map(people.map((p) => [p.id, p.full_name]));
  const canDecide = ctx.isHrHead && !mine && c.status === "recommended";

  return (
    <div className="max-w-[900px]">
      <PageHeader title={emp?.full_name ?? "Promotion file"} sub={<>{c.snapshot.name} · <Status tone={PROMO_TONE[c.status]}>{PROMO_STATUS[c.status]}</Status></>}>
        <Link href="/promotion" className={btnGhost}>All files</Link>
        {(hr || mine) && ["draft", "submitted", "committee", "recommended"].includes(c.status) && (
          <ActionForm action={withdrawCase}><input type="hidden" name="case_id" value={c.id} /><Submit className={btnQuiet} pending="Withdrawing">Withdraw</Submit></ActionForm>
        )}
      </PageHeader>
      <div className="space-y-4">
        <Section title="Eligibility">
          <p className="text-[13.5px] text-cx-text-2">
            {[c.from_level, c.to_level].filter(Boolean).join(" to ")}{c.from_level || c.to_level ? ". " : ""}
            In the present level since {fmtDate(c.level_since)} ({c.years_in_level} years; {c.snapshot.min_years} needed). {c.eligible ? "Eligible." : "Not yet eligible. Opened by HR with a reason: "}{c.override_note}
          </p>
          {c.snapshot.note && <p className="mt-2 text-[13px] text-cx-muted">{c.snapshot.note}</p>}
        </Section>

        <Section title="Claims" desc={editable ? "Fill in each section. Save as often as you like; submit when it is complete." : undefined}>
          <ActionForm action={saveClaims} className="space-y-5">
            <input type="hidden" name="case_id" value={c.id} />
            {sections.map((s) => (
              <div key={s.key}>
                <p className="text-[14px] font-medium text-cx-text">{s.title}{s.kind === "score" && s.min != null ? <span className="font-normal text-cx-muted"> · minimum {s.min}</span> : null}</p>
                {s.kind === "score" && (
                  <div className="mt-2 max-w-[160px]"><label htmlFor={`cs-${s.key}`} className={labelCls}>Score claimed</label>
                    <input id={`cs-${s.key}`} name={`score_${s.key}`} type="number" step="0.5" min={0} defaultValue={claims[s.key]?.score ?? ""} disabled={!editable} className={inputCls} /></div>
                )}
                <div className="mt-2"><label htmlFor={`ct-${s.key}`} className={labelCls}>{s.kind === "score" ? "Notes on what you did (optional)" : "Your account"}</label>
                  <textarea id={`ct-${s.key}`} name={`text_${s.key}`} rows={s.kind === "narrative" ? 5 : 2} maxLength={6000} defaultValue={claims[s.key]?.text ?? ""} disabled={!editable} className={inputCls} /></div>
                <ul className="mt-1.5 space-y-0.5">
                  {(ev ?? []).filter((e: { section_key: string | null }) => e.section_key === s.key).map((e: { id: number; title: string }) => (
                    <li key={e.id} className="text-[13px]"><Link href={`/promotion/${c.id}/evidence/${e.id}`} target="_blank" className="text-cx-link hover:underline">{e.title}</Link></li>
                  ))}
                </ul>
              </div>
            ))}
            {rules.length > 0 && (
              <div>
                <p className="text-[14px] font-medium text-cx-text">Declarations</p>
                {rules.map((r, i) => (
                  <label key={i} className="mt-1.5 flex items-start gap-2 text-[13.5px] text-cx-text-2">
                    <input type="checkbox" name={`rule_${i}`} defaultChecked={!!checks[String(i)]} disabled={!editable} className="mt-0.5 h-4 w-4 rounded border-cx-line-strong" /> {r}
                  </label>
                ))}
              </div>
            )}
            {editable && (
              <div className="flex gap-2">
                <button type="submit" name="intent" value="save" className={btnGhost}>Save</button>
                <button type="submit" name="intent" value="submit" className={btnPrimary}>Submit the file</button>
              </div>
            )}
          </ActionForm>
        </Section>

        <Section title="Evidence" desc="Certificates, publications, feedback summaries and the like. Files are private to you, HR and the committee.">
          {(ev ?? []).length ? (
            <ul className="mb-4 divide-y divide-cx-line">
              {(ev ?? []).map((e: { id: number; title: string; section_key: string | null; size_bytes: number | null }) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <div><Link href={`/promotion/${c.id}/evidence/${e.id}`} target="_blank" className="text-[14px] font-medium text-cx-link hover:underline">{e.title}</Link>
                    <p className="text-[12.5px] text-cx-muted">{sections.find((s) => s.key === e.section_key)?.title ?? "General"}{e.size_bytes ? ` · ${Math.max(1, Math.round(e.size_bytes / 1024))} KB` : ""}</p></div>
                  {(hr || (mine && c.status === "draft")) && <ActionForm action={removeEvidence}><input type="hidden" name="id" value={e.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                </li>
              ))}
            </ul>
          ) : <p className="mb-4 text-[13.5px] text-cx-muted">No evidence added yet.</p>}
          {(mine || hr) && ["draft", "submitted", "committee"].includes(c.status) && <EvidenceUpload caseId={c.id} sections={sections.map((s) => ({ key: s.key, title: s.title }))} />}
        </Section>

        {myReviews.some((r) => r.stage_no === c.current_stage && r.decision === "pending") && c.status === "committee" && (
          <Section title="Your decision" desc={`You are on the committee at: ${stages[c.current_stage - 1]?.name ?? "this stage"}.`}>
            {myReviews.filter((r) => r.stage_no === c.current_stage && r.decision === "pending").map((r) => (
              <ActionForm key={r.id} action={decideReview} className="space-y-3">
                <input type="hidden" name="id" value={r.id} />
                {sections.filter((s) => s.kind === "score").length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    {sections.filter((s) => s.kind === "score").map((s) => (
                      <div key={s.key}><label htmlFor={`vs-${s.key}`} className={labelCls}>Verified score: {s.title}</label><input id={`vs-${s.key}`} name={`vscore_${s.key}`} type="number" step="0.5" min={0} className={inputCls} /></div>
                    ))}
                  </div>
                )}
                <div><label htmlFor="vd-c" className={labelCls}>Comment (needed if you do not recommend)</label><textarea id="vd-c" name="comment" rows={3} required maxLength={2000} className={inputCls} /></div>
                <div className="flex gap-2">
                  <button name="decision" value="recommend" formNoValidate className={btnPrimary}>Recommend</button>
                  <button name="decision" value="not_recommend" className={btnDanger}>Do not recommend</button>
                </div>
              </ActionForm>
            ))}
          </Section>
        )}

        {(hr || reviews.length > 0) && c.status !== "draft" && (
          <Section title="Committee" desc={c.status === "committee" ? `Now at stage ${c.current_stage}: ${stages[c.current_stage - 1]?.name ?? ""}` : undefined}>
            {stages.length ? stages.map((st, i) => {
              const list = reviews.filter((r) => r.stage_no === i + 1);
              return (
                <div key={i} className="border-t border-cx-line py-3 first:border-t-0 first:pt-0">
                  <p className="text-[14px] font-medium text-cx-text">{i + 1}. {st.name}</p>
                  <ul className="mt-1 space-y-1">
                    {list.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-cx-text-2">
                        <span>{hr ? pname.get(r.reviewer_id) ?? "Member" : "You"}: {r.decision === "pending" ? "waiting" : r.decision === "recommend" ? "recommends" : "does not recommend"}{r.comment && hr ? `. ${r.comment}` : ""}</span>
                        {hr && r.decision === "pending" && <ActionForm action={removeMember}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                      </li>
                    ))}
                    {!list.length && <li className="text-[13px] text-cx-muted">No members yet.</li>}
                  </ul>
                  {hr && ["submitted", "committee"].includes(c.status) && i + 1 >= Math.max(1, c.current_stage) && (
                    <ActionForm action={assignCommittee} reset className="mt-2 flex flex-wrap items-center gap-2">
                      <input type="hidden" name="case_id" value={c.id} /><input type="hidden" name="stage" value={i + 1} />
                      <select required name="reviewer_id" aria-label="Member" className={`${inputCls} max-w-[260px]`}><option value="">Add a member</option>{people.filter((p) => p.id !== c.employee_id).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}</select>
                      <Submit className={btnGhost} pending="Adding">Add</Submit>
                    </ActionForm>
                  )}
                </div>
              );
            }) : <Empty>This template has no committee stages.</Empty>}
            {hr && c.status === "submitted" && (
              <ActionForm action={sendToCommittee} className="mt-3"><input type="hidden" name="case_id" value={c.id} /><Submit className={btnPrimary} pending="Sending">Send to the committee</Submit></ActionForm>
            )}
          </Section>
        )}

        {canDecide && (
          <Section title="Outcome" desc="Approving writes a promotion entry in the service book and leaves a pay revision for payroll.">
            <ActionForm action={recordOutcome} className="space-y-3">
              <input type="hidden" name="case_id" value={c.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="oc-d" className={labelCls}>Effective from</label><input id="oc-d" name="effective_on" type="date" className={inputCls} /></div>
                <div><label htmlFor="oc-r" className={labelCls}>Order number</label><input id="oc-r" name="order_ref" maxLength={100} className={inputCls} /></div>
                <div><label htmlFor="oc-g" className={labelCls}>New designation</label>
                  <select id="oc-g" name="designation_id" className={inputCls}><option value="">No change</option>{designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
                <div><label htmlFor="oc-p" className={labelCls}>New pay level (for payroll)</label><input id="oc-p" name="pay_level" maxLength={120} className={inputCls} /></div>
              </div>
              <div><label htmlFor="oc-n" className={labelCls}>Note</label><input id="oc-n" name="note" maxLength={500} className={inputCls} /></div>
              <div className="flex gap-2">
                <button name="decision" value="approve" className={btnPrimary}>Approve the promotion</button>
                <button name="decision" value="reject" className={btnDanger}>Do not approve</button>
              </div>
            </ActionForm>
          </Section>
        )}

        {["approved", "rejected"].includes(c.status) && (
          <Section title="Outcome">
            <p className="text-[14px] text-cx-text">{c.status === "approved" ? "Approved" : "Not approved"}{c.outcome_on ? ` · ${fmtDate(c.outcome_on)}` : ""}{c.order_ref ? ` · order ${c.order_ref}` : ""}</p>
            {c.outcome_note && <p className="mt-1 text-[13.5px] text-cx-text-2">{c.outcome_note}</p>}
            {hr && c.status === "approved" && c.pay_revision_status === "draft" && <p className="mt-2 text-[13px] text-cx-muted">Pay revision to {c.new_pay_level || "the new level"} is waiting for payroll.</p>}
          </Section>
        )}
      </div>
    </div>
  );
}
