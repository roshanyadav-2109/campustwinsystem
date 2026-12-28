import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf, peopleOf } from "@/lib/data";
import { progWord } from "@/lib/roles";
import { PageHeader, Section, Empty, Status, Chip, Meter, Kpi, kpiStrip, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { Panel } from "@/components/panel";
import { Student } from "@/components/people";
import { ActionForm, Submit } from "@/components/action-form";
import { saveScholarship, voteScholarship, decideScholarship, addToScholarship } from "../actions";
import { SchFields, STATUS, type Sch } from "../fields";
import { onPhone } from "@/phone/on-phone";
import { PhoneScholarship } from "@/phone/scholarships/scholarship";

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
  const awarded = apps.filter((a) => a.status === "awarded").length;
  const waiting = apps.filter((a) => ["applied", "shortlisted"].includes(a.status)).length;
  const money = (kind: string | null, v: number | null) => (kind === "percent" ? `${v}% of the fee` : `₹${Number(v).toLocaleString("en-IN")}`);
  const state = (a: App) => <Status tone={a.status === "awarded" ? "ok" : a.status === "rejected" ? "bad" : a.status === "withdrawn" ? "off" : "warn"}>{STATE[a.status] ?? a.status}</Status>;
  const acts = (a: App) => {
    const canVote = reviewer && ["applied", "shortlisted"].includes(a.status);
    const canDecide = ctx.isHead && !["withdrawn"].includes(a.status) && !a.handoff_note?.startsWith("Sent to Finance");
    return (
      <>
        {canVote && (
          <Panel button="Vote" title={`Vote on ${a.full_name}`}>
            <ActionForm action={voteScholarship} className="space-y-4"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="sch" value={s.id} />
              <div><label htmlFor={`v${a.id}`} className={labelCls}>Vote</label><select id={`v${a.id}`} name="vote" className={inputCls}><option value="approve">For</option><option value="reject">Against</option></select></div>
              <div><label htmlFor={`vn${a.id}`} className={labelCls}>Note</label><input id={`vn${a.id}`} name="note" className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Vote</Submit></ActionForm>
          </Panel>
        )}
        {canDecide && (
          <Panel button="Decide" title={`Decide on ${a.full_name}`}>
            <ActionForm action={decideScholarship} className="space-y-4"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="sch" value={s.id} />
              <div><label htmlFor={`d${a.id}`} className={labelCls}>Decision</label><select id={`d${a.id}`} name="decision" className={inputCls}><option value="award">Award</option><option value="reject">Do not award</option></select></div>
              <div className="grid grid-cols-3 gap-3">
                <div><label htmlFor={`k${a.id}`} className={labelCls}>Kind</label><select id={`k${a.id}`} name="award_kind" defaultValue={a.award_kind ?? s.award_kind} className={inputCls}><option value="percent">Percent</option><option value="amount">Amount</option></select></div>
                <div><label htmlFor={`av${a.id}`} className={labelCls}>A year</label><input id={`av${a.id}`} name="award_value" defaultValue={a.award_value ?? s.award_value} className={inputCls} /></div>
                <div><label htmlFor={`y${a.id}`} className={labelCls}>Years</label><input id={`y${a.id}`} name="years" type="number" min={1} max={6} defaultValue={a.years ?? s.years} className={inputCls} /></div>
              </div>
              <div><label htmlFor={`r${a.id}`} className={labelCls}>Reason (if not)</label><input id={`r${a.id}`} name="reason" className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Save</Submit>
            </ActionForm>
          </Panel>
        )}
      </>
    );
  };
  const about = (a: App) => (
    <>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {a.last_exam_pct != null && <Chip tone="info">{a.last_exam_pct}% marks</Chip>}
        {a.category && <Chip tone="off">{a.category.toUpperCase()}</Chip>}
        <Chip tone={a.docs_ok ? "ok" : "warn"}>{a.docs_ok ? "Documents approved" : "Documents pending"}</Chip>
        {!a.rules_ok && <Chip tone="bad">Does not meet the rules</Chip>}
        {a.votes.map((v, i) => <Chip key={i} tone={v.vote === "approve" ? "ok" : "bad"}>{v.name}{v.note ? `: ${v.note}` : ""}</Chip>)}
      </div>
      {!a.rules_ok && <p className="mt-1.5 text-[12.5px] text-cx-bad">Missing: {a.rules_failed.join("; ")}</p>}
      {a.statement && <p className="mt-2 break-words rounded-md bg-[#f6f7fb] px-3 py-2 text-[13.5px]">{a.statement}</p>}
      {a.status === "awarded" && <p className="mt-2 text-[13px] font-medium">{money(a.award_kind, a.award_value)} a year{a.years && a.years > 1 ? ` for ${a.years} years` : ""}{a.renewal && <span className="block font-normal text-cx-muted">To keep: {a.renewal}</span>}</p>}
      {a.reason && <p className="mt-1 text-[12.5px] text-cx-muted">{a.reason}</p>}
      {a.handoff_note && <p className="mt-1 text-[12.5px] text-cx-muted">{a.handoff_note}</p>}
    </>
  );
  const buttons = (
    <>
      {ctx.isHead && (
        <Panel button="Edit" title="Edit scholarship" wide>
          <ActionForm action={saveScholarship} className="space-y-4">
            <SchFields s={s} programmes={programmes.map((p) => ({ id: p.id, name: p.name }))} people={people.map((p) => ({ user_id: p.user_id, name: p.name }))} progLabel={progWord(ctx.brand.kind, true)} />
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Panel>
      )}
      {ctx.isCounsellor && (
        <Panel button="Add applicant" title="Add an applicant" className={btnPrimary}>
          <ActionForm action={addToScholarship} className="space-y-4"><input type="hidden" name="sch" value={s.id} />
            <div><label htmlFor="app_no" className={labelCls}>Application number<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="app_no" name="app_no" className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Adding">Add</Submit></ActionForm>
        </Panel>
      )}
    </>
  );
  const chip = <Chip tone={s.status === "open" ? "ok" : s.status === "draft" ? "warn" : "off"}>{s.status === "open" ? "Open" : STATUS[s.status] ?? s.status}</Chip>;
  const phone = await onPhone();
  if (phone) {
    return (
      <PhoneScholarship
        name={s.name} value={`${money(s.award_kind, s.award_value)} a year${s.years > 1 ? ` for ${s.years} years` : ""}`} chip={chip} buttons={buttons}
        numbers={[...(s.seats ? [["Places", s.seats] as [string, number]] : []), ["Waiting", waiting], ["Awarded", awarded]]} apps={apps} state={state} about={about} acts={acts}
      />
    );
  }
  return (
    <div>
      <PageHeader title={s.name} back={{ href: "/scholarships", label: "All scholarships" }}>
        {chip}
        {buttons}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="A year" value={s.award_kind === "percent" ? `${s.award_value}%` : `₹${Number(s.award_value).toLocaleString("en-IN")}`} sub={s.years > 1 ? `for ${s.years} years` : undefined} />
        <Kpi label="Waiting" ink="amber" value={waiting} />
        <Kpi label="Awarded" ink="green" value={s.seats ? <span className="block pt-1.5"><Meter value={awarded} of={s.seats} label={`${awarded} of ${s.seats} places`} /></span> : awarded} />
      </div>
      <Section title="Applicants" flush>
        {apps.length ? (
          <ul className="divide-y divide-cx-line">
            {apps.map((a) => {
              return (
                <li key={a.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Student href={`/applications/${a.application_id}`} name={a.full_name} small={[a.app_no, a.programme].filter(Boolean).join(", ")} />
                    <div className="flex flex-wrap items-center gap-2.5">
                      {state(a)}
                      {acts(a)}
                    </div>
                  </div>
                  {about(a)}
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nobody has applied yet</Empty>}
      </Section>
    </div>
  );
}
