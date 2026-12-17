import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, peopleOf } from "@/lib/data";
import { progWord } from "@/lib/roles";
import { PageHeader, Section, Empty, Status, inputBase, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveScholarship, voteScholarship, decideScholarship, addToScholarship } from "../actions";
import { SchFields, STATUS, type Sch } from "../fields";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scholarship" };
type App = { id: number; application_id: number; app_no: string | null; full_name: string; programme: string | null; last_exam_pct: number | null; category: string | null; statement: string | null;
  rules_ok: boolean; rules_failed: string[]; status: string; votes: { by: string; name: string; vote: string; note: string }[]; award_kind: string | null; award_value: number | null;
  years: number | null; renewal: string | null; reason: string | null; handoff_note: string | null; docs_ok: boolean };
const STATE: Record<string, string> = { applied: "Applied", shortlisted: "Being reviewed", awarded: "Awarded", rejected: "Not awarded", withdrawn: "Withdrawn" };

export default async function SchPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("scholarship").select("id, name, kind, about, award_kind, award_value, years, renewal, seats, budget, programme_ids, rules, docs, committee, opens_on, closes_on, status").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const s = data as Sch | null;
  if (!s) notFound();
  const [{ data: as }, programmes, people] = await Promise.all([db.rpc("scholarship_apps", { p_org: ctx.org.id, p_scholarship: s.id }), programmesOf(ctx), peopleOf(ctx)]);
  const apps = (as ?? []) as App[];
  const reviewer = ctx.isHead || s.committee.includes(ctx.userId);
  return (
    <div className="max-w-[1100px] space-y-4">
      <PageHeader title={s.name} sub={`${STATUS[s.status] ?? s.status} · ${s.award_kind === "percent" ? `${s.award_value}% of the fee` : `Rs ${Number(s.award_value).toLocaleString("en-IN")}`} a year${s.years > 1 ? ` for ${s.years} years` : ""}${s.seats ? ` · ${s.seats} places` : ""}`}>
        <Link href="/scholarships" className={btnGhost}>All scholarships</Link>
      </PageHeader>
      <Section title="Applicants" flush>
        {apps.length ? (
          <ul className="divide-y divide-cx-line">
            {apps.map((a) => (
              <li key={a.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-cx-text"><Link href={`/applications/${a.application_id}`} className={linkCls}>{a.full_name}</Link> <span className="text-[12.5px] font-normal text-cx-muted">{a.app_no} · {a.programme ?? ""}{a.last_exam_pct != null ? ` · ${a.last_exam_pct}%` : ""}{a.category ? ` · ${a.category.toUpperCase()}` : ""}</span></p>
                    {!a.rules_ok && <p className="text-[12.5px] text-cx-bad">Does not meet: {a.rules_failed.join("; ")}</p>}
                    {a.statement && <p className="mt-1 text-[13px] text-cx-text-2">{a.statement}</p>}
                    <p className="mt-1 text-[12.5px] text-cx-muted">Documents: {a.docs_ok ? "all approved" : "not all approved yet"}</p>
                    {a.votes.length > 0 && <ul className="mt-1 text-[12.5px] text-cx-text-2">{a.votes.map((v, i) => <li key={i}>{v.name}: {v.vote === "approve" ? "for" : "against"}{v.note ? ` (${v.note})` : ""}</li>)}</ul>}
                    {a.status === "awarded" && <p className="mt-1 text-[13px] text-cx-text">{a.award_kind === "percent" ? `${a.award_value}% of the fee` : `Rs ${Number(a.award_value).toLocaleString("en-IN")}`} a year{a.years && a.years > 1 ? ` for ${a.years} years` : ""}{a.renewal ? ` · to keep: ${a.renewal}` : ""}</p>}
                    {a.reason && <p className="mt-1 text-[12.5px] text-cx-muted">{a.reason}</p>}
                    {a.handoff_note && <p className="mt-1 text-[12.5px] text-cx-muted">{a.handoff_note}</p>}
                  </div>
                  <Status tone={a.status === "awarded" ? "ok" : a.status === "rejected" ? "bad" : a.status === "withdrawn" ? "off" : "warn"}>{STATE[a.status] ?? a.status}</Status>
                </div>
                {reviewer && ["applied", "shortlisted"].includes(a.status) && (
                  <ActionForm action={voteScholarship} className="mt-2 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="sch" value={s.id} />
                    <select name="vote" aria-label="Vote" className={inputBase}><option value="approve">For</option><option value="reject">Against</option></select>
                    <input name="note" placeholder="Note" aria-label="Note" className={`${inputBase} w-64`} /><Submit className={btnGhost} pending="Saving">Vote</Submit></ActionForm>
                )}
                {ctx.isHead && !["withdrawn"].includes(a.status) && !a.handoff_note?.startsWith("Sent to Finance") && (
                  <details className="mt-2"><summary className="cursor-pointer text-[13px] text-cx-link">Decide</summary>
                    <ActionForm action={decideScholarship} className="mt-2 grid gap-2 sm:grid-cols-[repeat(5,minmax(0,1fr))_auto] sm:items-end"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="sch" value={s.id} />
                      <div><label className={labelCls}>Decision</label><select name="decision" className={inputCls}><option value="award">Award</option><option value="reject">Do not award</option></select></div>
                      <div><label className={labelCls}>Kind</label><select name="award_kind" defaultValue={a.award_kind ?? s.award_kind} className={inputCls}><option value="percent">Percent</option><option value="amount">Amount</option></select></div>
                      <div><label className={labelCls}>A year</label><input name="award_value" defaultValue={a.award_value ?? s.award_value} className={inputCls} /></div>
                      <div><label className={labelCls}>Years</label><input name="years" type="number" min={1} max={6} defaultValue={a.years ?? s.years} className={inputCls} /></div>
                      <div><label className={labelCls}>Reason (if not)</label><input name="reason" className={inputCls} /></div>
                      <Submit className={btnPrimary} pending="Saving">Save</Submit>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>Nobody has applied yet.</Empty>}
        {ctx.isCounsellor && (
          <div className="border-t border-cx-line px-5 py-3">
            <ActionForm action={addToScholarship} className="flex flex-wrap items-end gap-2"><input type="hidden" name="sch" value={s.id} />
              <input name="app_no" placeholder="Application number" aria-label="Application number" className={`${inputBase} w-48`} /><Submit className={btnGhost} pending="Adding">Add an applicant</Submit></ActionForm>
          </div>
        )}
      </Section>
      {ctx.isHead && (
        <Section title="Settings">
          <ActionForm action={saveScholarship} className="space-y-3">
            <SchFields s={s} programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} people={people.map((p) => ({ user_id: p.user_id, name: p.name }))} progLabel={progWord(ctx.brand.kind, true)} />
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
