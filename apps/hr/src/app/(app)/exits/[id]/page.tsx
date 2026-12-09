import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { setGratuityForfeit } from "../../conditions-actions";
import { fmtDate, todayIST } from "@/lib/format";
import { inr } from "@/lib/payroll";
import { EXIT_QUESTIONS, EXIT_REASONS, FF_STATUS, SEP_STATUS, sepKindLabel, type SepRow } from "@/lib/flow";
import { PageHeader, Section, Status, inputCls, labelCls, btnPrimary, btnGhost, btnDanger, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/require-when";
import { acceptSeparation, addClearanceItem, changeLastDay, clearItem, completeSeparation, issueLetters, rejectSeparation, saveInterview, withdrawSeparation } from "../actions";

export const metadata = { title: "Separation" };
export const dynamic = "force-dynamic";

type Item = { id: number; department: string; item: string; owner_employee_id: number | null; owner: string | null; status: string; recovery_amount: number | null; note: string | null; cleared_on: string | null; can_sign: boolean };
type Case = SepRow & {
  own: boolean; clearance: Item[]; ff_id: number | null; ff_status: string | null;
  interview: { reason_category: string | null; would_rehire: boolean | null; would_recommend: boolean | null; notes: string | null; answers: Record<string, string> } | null;
};

function NoticeFields({ short, waivedFor }: { short?: boolean; waivedFor?: string | null }) {
  return (
    <>
      <div><label className={labelCls}>If the notice is short</label>
        <select name="notice_action" defaultValue={short ? "recover" : ""} className={inputCls}><option value="">Not applicable</option><option value="recover">Recover the notice pay</option><option value="waive">Waive it (HR Head)</option></select></div>
      <RequireWhen field="notice_action" values={["waive"]}><label className={labelCls}>Reason for waiving</label><input name="waiver_reason" data-req defaultValue={waivedFor ?? ""} maxLength={300} className={inputCls} /></RequireWhen>
    </>
  );
}

export default async function SeparationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const { data } = await db.rpc("separation_get", { p_sep: Number(id) });
  if (!data) notFound();
  const s = data as Case;
  const hr = (ctx.roles.includes("hr_head") || ctx.roles.includes("hr_exec")) && !s.own;
  const payroll = ctx.roles.includes("payroll") || ctx.roles.includes("hr_head") || ctx.roles.includes("accounts");
  const today = todayIST();
  const due = !!s.last_working_day && s.last_working_day <= today;
  const live = s.status === "accepted" || s.status === "completed";
  const reason = (v: string | null) => EXIT_REASONS.find(([k]) => k === v)?.[1] ?? "";
  // 0662: gratuity forfeiture order on a termination (HR Head)
  const head = ctx.roles.includes("hr_head") && !s.own;
  const { data: gf } = head && s.kind === "termination" && live
    ? await db.from("separation").select("gratuity_forfeit, gratuity_forfeit_ref").eq("id", s.id).maybeSingle() as { data: { gratuity_forfeit: boolean; gratuity_forfeit_ref: string | null } | null }
    : { data: null };
  const { data: people } = hr && live ? await db.from("employee").select("id, full_name, code").eq("org_id", ctx.org.id).neq("status", "left").order("full_name").limit(1500) : { data: [] };

  return (
    <div className="max-w-[1000px] space-y-5">
      <PageHeader title={`${s.employee}`} sub={`${sepKindLabel(s.kind)} · ${s.code}${s.department ? ` · ${s.department}` : ""}`}>
        <Link href="/exits" className="text-[13px] font-medium text-cx-link hover:underline">All exits</Link>
        {s.status === "completed" && payroll && <Link href={`/settlement/${s.id}`} className={btnGhost}>Final settlement: {FF_STATUS[s.ff_status ?? "not_started"]}</Link>}
      </PageHeader>

      <Section title="Details" right={<Status tone={s.status === "completed" ? "ok" : s.status === "rejected" ? "bad" : "warn"}>{SEP_STATUS[s.status] ?? s.status}</Status>}>
        <dl className="grid gap-x-8 gap-y-2 text-[13.5px] sm:grid-cols-2">
          <div className="flex gap-2"><dt className="w-40 text-cx-muted">Notice given on</dt><dd>{fmtDate(s.resignation_date)}</dd></div>
          <div className="flex gap-2"><dt className="w-40 text-cx-muted">Notice period</dt><dd>{s.notice_days} days</dd></div>
          <div className="flex gap-2"><dt className="w-40 text-cx-muted">Last working day</dt><dd>{s.last_working_day ? fmtDate(s.last_working_day) : s.requested_last_day ? `Asked for ${fmtDate(s.requested_last_day)}` : "Not set"}</dd></div>
          <div className="flex gap-2"><dt className="w-40 text-cx-muted">Notice short by</dt><dd>{s.notice_shortfall} day(s){s.notice_action === "recover" ? ", to be recovered" : s.notice_action === "waive" ? `, waived (${s.waiver_reason ?? ""})` : ""}</dd></div>
          {s.reason && <div className="flex gap-2 sm:col-span-2"><dt className="w-40 text-cx-muted">Reason</dt><dd>{s.reason}</dd></div>}
          {s.decision_note && <div className="flex gap-2 sm:col-span-2"><dt className="w-40 text-cx-muted">HR note</dt><dd>{s.decision_note}</dd></div>}
        </dl>
      </Section>

      {hr && s.status === "submitted" && (
        <Section title="Decide" desc="Accepting sets the last working day. Payroll stops after that day.">
          <ActionForm action={acceptSeparation} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="id" value={s.id} />
            <div><label className={labelCls}>Last working day</label><input required name="last_day" type="date" min={s.resignation_date} defaultValue={s.requested_last_day ?? ""} className={inputCls} /></div>
            <NoticeFields short />
            <div className="sm:col-span-3"><label className={labelCls}>Note</label><input name="note" maxLength={500} className={inputCls} /></div>
            <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Accepting">Accept</Submit></div>
          </ActionForm>
          <ActionForm action={rejectSeparation} className="mt-4 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={s.id} />
            <div className="min-w-[240px] flex-1"><label className={labelCls}>Do not accept, with a reason</label><input name="note" required minLength={3} maxLength={500} className={inputCls} /></div>
            <Submit className={btnDanger} pending="Working">Do not accept</Submit>
          </ActionForm>
        </Section>
      )}

      {live && (
        <Section title="Clearance" desc="Each owner signs off their item. A recovery (for example equipment not returned) is deducted in the final settlement." flush>
          <div className="divide-y divide-cx-line">
            {s.clearance.map((c) => (
              <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-[220px] flex-1">
                  <p className="text-[13.5px] font-medium text-cx-text">{c.department}</p>
                  <p className="text-[13px] text-cx-text-2">{c.item}</p>
                  <p className="text-[12px] text-cx-faint">Signs off: {c.owner ?? "HR"}{c.cleared_on ? ` · ${fmtDate(c.cleared_on)}` : ""}{c.note ? ` · ${c.note}` : ""}{c.recovery_amount ? ` · recovery Rs ${inr(c.recovery_amount)}` : ""}</p>
                </div>
                <div className="flex items-start gap-2">
                  <Status tone={c.status === "pending" ? "warn" : "ok"}>{c.status === "pending" ? "Pending" : c.status === "cleared" ? "Signed off" : "Not applicable"}</Status>
                  {c.can_sign && (
                    <ActionForm action={clearItem} className="flex flex-wrap items-center gap-1.5">
                      <input type="hidden" name="item" value={c.id} />
                      <input name="recovery" inputMode="decimal" placeholder="Recovery Rs" aria-label="Recovery amount" className={inputCls + " !w-28"} />
                      <input name="note" required placeholder="Note" aria-label="Note" maxLength={300} className={inputCls + " !w-36"} />
                      <button name="status" value="cleared" formNoValidate className={btnGhost}>Sign off</button>
                      <button name="status" value="not_applicable" className={btnGhost}>Not applicable</button>
                      {c.status !== "pending" && <button name="status" value="pending" formNoValidate className={btnGhost}>Reopen</button>}
                    </ActionForm>
                  )}
                </div>
              </div>
            ))}
          </div>
          {hr && (
            <ActionForm action={addClearanceItem} className="grid gap-2 border-t border-cx-line px-5 py-3 sm:grid-cols-4" reset>
              <input type="hidden" name="id" value={s.id} />
              <input name="department" required placeholder="Department" aria-label="Department" maxLength={80} className={inputCls} />
              <input name="item" required placeholder="What has to be cleared" aria-label="Item" maxLength={200} className={inputCls} />
              <select name="owner" aria-label="Signs off" className={inputCls}><option value="">HR signs off</option>{((people ?? []) as { id: number; full_name: string }[]).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
              <Submit className={btnGhost} pending="Adding">Add an item</Submit>
            </ActionForm>
          )}
        </Section>
      )}

      {hr && s.status === "accepted" && (
        <Section title="Last working day">
          <ActionForm action={changeLastDay} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="id" value={s.id} />
            <div><label className={labelCls}>Last working day</label><input required name="last_day" type="date" defaultValue={s.last_working_day ?? ""} min={s.resignation_date} className={inputCls} /></div>
            <NoticeFields short={s.notice_action === "recover"} waivedFor={s.waiver_reason} />
            <div className="flex items-end"><Submit className={btnGhost} pending="Saving">Change</Submit></div>
          </ActionForm>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <ActionForm action={completeSeparation}>
              <input type="hidden" name="id" value={s.id} />
              <Submit className={btnPrimary} pending="Working">The person has left: complete</Submit>
            </ActionForm>
            {!due && <p className="text-[12.5px] text-cx-muted">Available from the last working day. It also happens by itself the day after.</p>}
            <ActionForm action={withdrawSeparation}><input type="hidden" name="id" value={s.id} /><Submit className={btnDanger} pending="Working">Withdraw this separation</Submit></ActionForm>
          </div>
        </Section>
      )}

      {gf && (
        <Section title="Gratuity" desc="A termination for misconduct can forfeit gratuity (section 4(6)) by a written order. Decide before the final settlement is approved.">
          <ActionForm action={setGratuityForfeit} className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)_auto] sm:items-end">
            <input type="hidden" name="id" value={s.id} />
            <div><label className={labelCls}>Gratuity</label><select required name="forfeit" defaultValue={gf.gratuity_forfeit ? "yes" : "no"} className={inputCls}><option value="no">Paid as due</option><option value="yes">Forfeited by order</option></select></div>
            <div><label className={labelCls}>Order reference</label><input name="order_ref" defaultValue={gf.gratuity_forfeit_ref ?? ""} maxLength={100} className={inputCls} /></div>
            <Submit className={btnGhost} pending="Saving">Save</Submit>
          </ActionForm>
        </Section>
      )}

      {hr && live && (
        <Section title="Exit interview" desc="Only HR sees this.">
          <ActionForm action={saveInterview} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="id" value={s.id} />
            <div><label className={labelCls}>Main reason</label><select name="reason_category" defaultValue={s.interview?.reason_category ?? ""} className={inputCls}><option value="">Not stated</option>{EXIT_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Would rejoin</label><select name="would_rehire" defaultValue={s.interview?.would_rehire === null || s.interview?.would_rehire === undefined ? "" : s.interview.would_rehire ? "yes" : "no"} className={inputCls}><option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select></div>
              <div><label className={labelCls}>Would recommend us</label><select name="would_recommend" defaultValue={s.interview?.would_recommend === null || s.interview?.would_recommend === undefined ? "" : s.interview.would_recommend ? "yes" : "no"} className={inputCls}><option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select></div>
            </div>
            {EXIT_QUESTIONS.map((q) => <div key={q} className="sm:col-span-2"><label className={labelCls}>{q}</label><input name={`q_${q}`} defaultValue={s.interview?.answers?.[q] ?? ""} maxLength={1500} className={inputCls} /></div>)}
            <div className="sm:col-span-2"><label className={labelCls}>Notes</label><input name="notes" defaultValue={s.interview?.notes ?? ""} maxLength={2000} className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnGhost} pending="Saving">Save{s.interview?.reason_category ? ` (${reason(s.interview.reason_category)})` : ""}</Submit></div>
          </ActionForm>
        </Section>
      )}

      {hr && s.status === "completed" && (
        <Section title="Letters" desc="Made from the relieving and experience letter templates.">
          <div className="flex flex-wrap items-center gap-3">
            {s.relieving_letter_id && <Link href={`/print/letter/${s.relieving_letter_id}`} className={linkCls}>Relieving letter</Link>}
            {s.experience_letter_id && <Link href={`/print/letter/${s.experience_letter_id}`} className={linkCls}>Experience letter</Link>}
            {!(s.relieving_letter_id && s.experience_letter_id) && (
              <ActionForm action={issueLetters}><input type="hidden" name="id" value={s.id} /><Submit className={btnGhost} pending="Issuing">Issue the letters</Submit></ActionForm>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}
