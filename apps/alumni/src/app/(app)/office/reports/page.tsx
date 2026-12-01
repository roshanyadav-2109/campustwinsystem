import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fyOf, todayIST, inr } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { PrintButton } from "@/components/print-button";
import { saveAssociation, addContribution, deleteContribution, addDefaultBands, saveBand, deleteBand } from "../../engage-actions";

export const metadata = { title: "Reports" };

const TABS = [["overview", "Alumni"], ["employment", "Work and studies"], ["engagement", "Engagement"], ["giving", "Giving"], ["chapters", "Chapters"], ["naac", "NAAC 5.4 pack"], ["nirf", "NIRF helper"]] as const;
type KV = { k: string; n: number; verified?: number; employed?: number; higher_studies?: number; unknown?: number; amount?: number };

function Breakdown({ title, rows, cols, exportKey }: { title: string; rows: KV[]; cols: { label: string; f: (r: KV) => string | number }[]; exportKey?: string }) {
  return (
    <Section title={title} flush right={exportKey ? <a className="text-[13px] text-cx-link hover:underline" href={`/api/report-export?kind=${exportKey}`}>CSV</a> : undefined}>
      {rows.length ? (
        <Table head={[{ label: "" }, ...cols.map((c) => ({ label: c.label, right: true }))]}>
          {rows.map((r) => <tr key={r.k}><td className={td}>{r.k}</td>{cols.map((c) => <td key={c.label} className={`${td} text-right tabular-nums`}>{c.f(r)}</td>)}</tr>)}
        </Table>
      ) : <Empty>Nothing recorded yet.</Empty>}
    </Section>
  );
}

export default async function Reports({ searchParams }: { searchParams: Promise<{ tab?: string; fy?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const { db, org, isOfficeAdmin, isFinance } = await requireOffice();
  const l = loose(db);
  const tab = TABS.some((t) => t[0] === sp.tab) ? sp.tab! : "overview";
  const today = todayIST();
  const nowFy = Number(fyOf(today).start.slice(0, 4));
  const fy = Number(sp.fy) || nowFy;
  const from = Number(sp.from) || nowFy - 4, to = Number(sp.to) || nowFy;
  const canEdit = isOfficeAdmin || isFinance;

  let body: React.ReactNode = null;
  if (tab === "overview") {
    const { data: o } = await l.rpc("report_overview", { p_org: org.id });
    body = o && (
      <>
        <div className={kpiStrip}><Kpi label="Alumni records" value={o.total} /><Kpi label="Verified" value={o.verified} sub={o.verified_pct != null ? `${o.verified_pct}%` : undefined} /><Kpi label="Waiting" value={o.pending} /></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Breakdown title="By batch" rows={o.by_batch} cols={[{ label: "Alumni", f: (r) => r.n }, { label: "Verified", f: (r) => r.verified ?? 0 }]} exportKey="overview" />
          <Breakdown title="By programme" rows={o.by_programme} cols={[{ label: "Alumni", f: (r) => r.n }, { label: "Verified", f: (r) => r.verified ?? 0 }]} />
          <Breakdown title="By campus" rows={o.by_campus} cols={[{ label: "Alumni", f: (r) => r.n }, { label: "Verified", f: (r) => r.verified ?? 0 }]} />
          <Breakdown title="By country" rows={o.by_country} cols={[{ label: "Alumni", f: (r) => r.n }, { label: "Verified", f: (r) => r.verified ?? 0 }]} />
        </div>
      </>
    );
  } else if (tab === "employment") {
    const { data: e } = await l.rpc("report_employment", { p_org: org.id });
    body = e && (
      <>
        <div className={kpiStrip}><Kpi label="Verified alumni" value={e.verified} /><Kpi label="Working" value={e.employed} /><Kpi label="In higher studies" value={e.higher_studies} /><Kpi label="Not recorded" value={e.unknown} /></div>
        <Breakdown title="By batch" rows={e.by_batch} cols={[{ label: "Alumni", f: (r) => r.n }, { label: "Working", f: (r) => r.employed ?? 0 }, { label: "Higher studies", f: (r) => r.higher_studies ?? 0 }, { label: "Not recorded", f: (r) => r.unknown ?? 0 }]} exportKey="employment" />
        <p className="mt-3 text-[12.5px] text-cx-muted">From what alumni and the office have recorded on profiles. For fuller data run the career tracer survey{e.tracer ? ` (${e.tracer.responses} answers so far)` : ""}.</p>
      </>
    );
  } else if (tab === "engagement") {
    const { data: g } = await l.rpc("report_engagement", { p_org: org.id, p_from: sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : null, p_to: sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : null });
    body = g && (
      <>
        <form className="mb-4 flex flex-wrap items-end gap-2"><input type="hidden" name="tab" value="engagement" />
          <div><label className={labelCls} htmlFor="ef">From</label><input id="ef" name="from" type="date" defaultValue={sp.from} className={inputCls} /></div>
          <div><label className={labelCls} htmlFor="et">To</label><input id="et" name="to" type="date" defaultValue={sp.to} className={inputCls} /></div><button className={btnGhost}>Show</button></form>
        <div className={kpiStrip}><Kpi label="Events held" value={g.events} /><Kpi label="Registrations" value={g.registrations} /><Kpi label="Attended" value={g.attended} sub={`${g.attendees} alumni`} /><Kpi label="Newly verified" value={g.new_verified} />
          <Kpi label="Mentoring pairs started" value={g.mentor_pairs_started} sub={`${g.mentor_pairs_active} active`} /><Kpi label="Mentoring sessions" value={g.mentor_sessions} /><Kpi label="Referral requests" value={g.referral_requests} /><Kpi label="Jobs posted" value={g.jobs_posted} />
          <Kpi label="News posts" value={g.posts} /><Kpi label="Survey answers" value={g.survey_answers} /><Kpi label="Alumni who gave" value={g.donors} /></div>
        <p className="text-[12.5px] text-cx-muted">Default range is the last 12 months. Sign-in counts are not recorded.</p>
      </>
    );
  } else if (tab === "giving") {
    const { data: g } = await l.rpc("report_giving", { p_org: org.id, p_fy: fy });
    body = g && (
      <>
        <form className="mb-4 flex items-end gap-2"><input type="hidden" name="tab" value="giving" /><div><label className={labelCls} htmlFor="fy">Financial year starting</label><input id="fy" name="fy" type="number" defaultValue={fy} className={`${inputCls} w-28`} /></div><button className={btnGhost}>Show</button></form>
        <div className={kpiStrip}><Kpi label={`Received ${fy}-${String((fy + 1) % 100).padStart(2, "0")}`} value={inr(g.total)} sub={`${g.gifts} gifts`} /><Kpi label="Donors" value={g.donors} /><Kpi label="Alumni participation" value={g.participation_pct != null ? `${g.participation_pct}%` : "-"} sub={`${g.alumni_donors} alumni`} />
          <Kpi label="Donors who gave again" value={g.retained_donors} sub={`of ${g.previous_donors} last year`} /></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Breakdown title="By campaign" rows={g.by_campaign} cols={[{ label: "Gifts", f: (r) => r.n }, { label: "Amount", f: (r) => inr(r.amount ?? 0) }]} exportKey="giving" />
          <Breakdown title="By fund" rows={g.by_fund_type} cols={[{ label: "Gifts", f: (r) => r.n }, { label: "Amount", f: (r) => inr(r.amount ?? 0) }]} />
          <Breakdown title="By batch" rows={g.by_batch} cols={[{ label: "Gifts", f: (r) => r.n }, { label: "Amount", f: (r) => inr(r.amount ?? 0) }]} />
          <Breakdown title="By year" rows={g.by_year} cols={[{ label: "Gifts", f: (r) => r.n }, { label: "Amount", f: (r) => inr(r.amount ?? 0) }]} />
        </div>
      </>
    );
  } else if (tab === "chapters") {
    const { data: c } = await l.rpc("report_chapters", { p_org: org.id });
    const rows = (c ?? []) as { id: number; name: string; kind: string; members: number; events: number; posts_90d: number }[];
    body = rows.length ? (
      <Section flush><Table head={[{ label: "Chapter" }, { label: "Members", right: true }, { label: "Events, 12 months", right: true }, { label: "Posts, 90 days", right: true }]}>
        {rows.map((r) => <tr key={r.id}><td className={td}>{r.name} <span className="text-cx-faint">({r.kind})</span></td><td className={`${td} text-right tabular-nums`}>{r.members}</td><td className={`${td} text-right tabular-nums`}>{r.events}</td><td className={`${td} text-right tabular-nums`}>{r.posts_90d}</td></tr>)}
      </Table></Section>
    ) : <Section><Empty>No chapters yet.</Empty></Section>;
  } else if (tab === "naac") {
    const [{ data: p }, { data: contribs }, { data: bands }, { data: eng }] = await Promise.all([
      l.rpc("naac_54", { p_org: org.id, p_from_fy: from, p_to_fy: to }),
      l.from("contribution").select("id, kind, description, amount, fy, proof_url").eq("org_id", org.id).gte("fy", from).lte("fy", to).order("fy", { ascending: false }).limit(200),
      l.from("naac_band").select("id, label, lo_lakhs, hi_lakhs, effective_from, verified, source_note").eq("org_id", org.id).order("lo_lakhs"),
      l.rpc("engagement_summary", { p_org: org.id }),
    ]);
    const a = p?.association;
    body = p && (
      <div className="space-y-4">
        <p className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2">Supporting data for your own submission, not a compliance claim. Wording, years and contribution bands differ from cycle to cycle: confirm each against the current manual before you submit.</p>
        <form className="flex items-end gap-2"><input type="hidden" name="tab" value="naac" /><div><label className={labelCls} htmlFor="nf">From year</label><input id="nf" name="from" type="number" defaultValue={from} className={`${inputCls} w-28`} /></div>
          <div><label className={labelCls} htmlFor="nt">To year</label><input id="nt" name="to" type="number" defaultValue={to} className={`${inputCls} w-28`} /></div><button className={btnGhost}>Show</button><PrintButton /><a className={btnGhost} href={`/api/report-export?kind=naac&from=${from}&to=${to}`}>CSV</a></form>
        <Section title="5.4.1 Registered alumni association" desc="The details you enter here appear in the pack.">
          {canEdit ? (
            <ActionForm action={saveAssociation} className="grid gap-3 md:grid-cols-3">
              <div><label className={labelCls} htmlFor="an">Name</label><input id="an" name="name" defaultValue={a?.name ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ar">Registration number</label><input id="ar" name="reg_no" defaultValue={a?.reg_no ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ay">Year registered</label><input id="ay" name="reg_year" inputMode="numeric" defaultValue={a?.reg_year ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="aa">Act or authority</label><input id="aa" name="act" defaultValue={a?.act ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ad">Registered on</label><input id="ad" name="registered_on" type="date" defaultValue={a?.registered_on ?? ""} className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="ass">Address</label><input id="ass" name="address" defaultValue={a?.address ?? ""} className={inputCls} /></div>
              <div className="md:col-span-3"><label className={labelCls} htmlFor="ano">Note</label><input id="ano" name="note" defaultValue={a?.note ?? ""} className={inputCls} /></div>
              <div><Submit className={btnPrimary}>Save</Submit></div>
            </ActionForm>
          ) : a ? <p className="text-[14px] text-cx-text-2">{a.name} · {a.reg_no} · {a.reg_year} · {a.act}</p> : <Empty>Not entered yet.</Empty>}
        </Section>
        <Section title="5.4.2 Alumni contribution by financial year" flush>
          <Table head={[{ label: "Year" }, { label: "Donations", right: true }, { label: "Other", right: true }, { label: "Receipts", right: true }, { label: "Proofs", right: true }, { label: "Meetings", right: true }, { label: "Attended", right: true }, { label: "Talks", right: true }]}>
            {(p.years as { fy: number; label: string; donations: number; other_contributions: number; donation_receipts: number; contribution_proofs: number; contribution_rows: number; meetings: number; meeting_attendance: number; lectures: number }[]).map((y) => (
              <tr key={y.fy}><td className={td}>{y.label}</td><td className={`${td} text-right tabular-nums`}>{inr(y.donations)}</td><td className={`${td} text-right tabular-nums`}>{inr(y.other_contributions)}</td><td className={`${td} text-right tabular-nums`}>{y.donation_receipts}</td>
                <td className={`${td} text-right tabular-nums`}>{y.contribution_proofs}/{y.contribution_rows}</td><td className={`${td} text-right tabular-nums`}>{y.meetings}</td><td className={`${td} text-right tabular-nums`}>{y.meeting_attendance}</td><td className={`${td} text-right tabular-nums`}>{y.lectures}</td></tr>
            ))}
          </Table>
          <div className="border-t border-cx-line px-5 py-3 text-[14px] text-cx-text">Total {inr(p.total_inr)} ({p.total_lakhs} lakh) · {p.band ? <>band <b>{p.band.label}</b> {p.band.verified ? <Status tone="ok">confirmed</Status> : <Status tone="warn">unverified</Status>}</> : p.bands_configured ? "no band matches" : "no bands set up yet"}</div>
          <p className="px-5 pb-3 text-[12.5px] text-cx-muted">Meetings are events of kind &ldquo;association meeting&rdquo; and talks are &ldquo;guest lecture&rdquo; (create them under Events). Donations are recorded, non-test gifts.</p>
        </Section>
        {canEdit && (
          <Section title="Other contributions" desc="In kind or other support, with a link to the proof." flush>
            {(contribs ?? []).length > 0 && (
              <Table head={[{ label: "Year" }, { label: "What" }, { label: "Kind" }, { label: "Amount", right: true }, { label: "Proof" }, { label: "" }]}>
                {((contribs ?? []) as { id: number; kind: string; description: string; amount: number; fy: number; proof_url: string | null }[]).map((c) => (
                  <tr key={c.id}><td className={td}>{c.fy}</td><td className={td}>{c.description}</td><td className={td}>{c.kind}</td><td className={`${td} text-right tabular-nums`}>{inr(c.amount)}</td>
                    <td className={td}>{c.proof_url ? <a href={c.proof_url} target="_blank" rel="noopener noreferrer" className="text-cx-link hover:underline">Open</a> : ""}</td>
                    <td className={td}><ActionForm action={deleteContribution}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></td></tr>
                ))}
              </Table>
            )}
            <div className="border-t border-cx-line p-5">
              <ActionForm action={addContribution} reset className="grid gap-3 md:grid-cols-6">
                <div className="md:col-span-2"><label className={labelCls} htmlFor="cd">What</label><input id="cd" name="description" required maxLength={300} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="ck">Kind</label><select id="ck" name="kind" className={inputCls}><option value="cash">Cash</option><option value="in_kind">In kind</option><option value="other">Other</option></select></div>
                <div><label className={labelCls} htmlFor="ca">Amount (₹)</label><input id="ca" name="amount" inputMode="decimal" required className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="cf">Year starting</label><input id="cf" name="fy" type="number" required defaultValue={nowFy} className={inputCls} /></div>
                <div><label className={labelCls} htmlFor="cp">Proof link (https)</label><input id="cp" name="proof_url" type="url" className={inputCls} /></div>
                <div><Submit className={btnPrimary}>Add</Submit></div>
              </ActionForm>
            </div>
          </Section>
        )}
        <Section title="Contribution bands" desc="Editable and effective-dated. Marked unverified until you confirm them against the current manual." flush>
          {(bands ?? []).length ? (
            <Table head={[{ label: "Band" }, { label: "From (lakh)", right: true }, { label: "Below (lakh)", right: true }, { label: "Effective" }, { label: "" }]}>
              {((bands ?? []) as { id: number; label: string; lo_lakhs: number; hi_lakhs: number | null; effective_from: string; verified: boolean }[]).map((b) => (
                <tr key={b.id}><td className={td}>{b.label} {b.verified ? <Status tone="ok">confirmed</Status> : <Status tone="warn">unverified</Status>}</td><td className={`${td} text-right`}>{b.lo_lakhs}</td><td className={`${td} text-right`}>{b.hi_lakhs ?? "no limit"}</td><td className={td}>{b.effective_from}</td>
                  <td className={td}>{isOfficeAdmin && <span className="flex gap-3"><ActionForm action={saveBand}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="label" value={b.label} /><input type="hidden" name="lo" value={b.lo_lakhs} /><input type="hidden" name="hi" value={b.hi_lakhs ?? ""} /><input type="hidden" name="from" value={b.effective_from} />{!b.verified && <input type="hidden" name="verified" value="on" />}<Submit className={btnQuiet}>{b.verified ? "Unconfirm" : "Confirm"}</Submit></ActionForm>
                    <ActionForm action={deleteBand}><input type="hidden" name="id" value={b.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm></span>}</td></tr>
              ))}
            </Table>
          ) : isOfficeAdmin ? <div className="p-5"><ActionForm action={addDefaultBands}><Submit className={btnGhost}>Add the common bands as a starting point</Submit></ActionForm></div> : <Empty>No bands set up.</Empty>}
        </Section>
        {p.feedback && (
          <Section title="Alumni feedback" desc={`${p.feedback.survey.title}: ${p.feedback.responses} answers from ${p.feedback.eligible} asked`} flush>
            {p.feedback.suppressed ? <Empty>Fewer than five answers.</Empty> : (
              <Table head={[{ label: "Statement" }, { label: "Average", right: true }, { label: "Answers", right: true }]}>
                {(p.feedback.questions as { id: number; text: string; type: string; avg: number | null; answered: number }[]).filter((q) => q.type === "scale").map((q) => <tr key={q.id}><td className={td}>{q.text}</td><td className={`${td} text-right tabular-nums`}>{q.avg}</td><td className={`${td} text-right tabular-nums`}>{q.answered}</td></tr>)}
              </Table>
            )}
          </Section>
        )}
        {eng && (
          <Section title="Engagement summary" desc={`Over the last ${eng.window_months} months`}>
            <div className={kpiStrip}><Kpi label="Verified alumni" value={eng.alumni} /><Kpi label="Took part in something" value={eng.engaged} sub={eng.engaged_pct != null ? `${eng.engaged_pct}%` : undefined} /><Kpi label="Attended events" value={eng.attended_events} /><Kpi label="Mentoring" value={eng.mentoring} /><Kpi label="Gave" value={eng.donors} /></div>
          </Section>
        )}
      </div>
    );
  } else if (tab === "nirf") {
    const { data: r } = await l.rpc("nirf_helper", { p_org: org.id, p_from_year: from - 5, p_to_year: to });
    const rows = (r ?? []) as { batch: number; graduated: number; higher_studies: number; employed: number; unknown: number }[];
    body = (
      <>
        <p className="mb-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13px] text-cx-text-2">Supporting data from verified alumni records, by batch. Confirm the template against the current NIRF data capture sheet; this page does not file anything.</p>
        <form className="mb-4 flex items-end gap-2"><input type="hidden" name="tab" value="nirf" /><div><label className={labelCls} htmlFor="fb">Batches up to</label><input id="fb" name="to" type="number" defaultValue={to} className={`${inputCls} w-28`} /></div><button className={btnGhost}>Show</button><a className={btnGhost} href={`/api/report-export?kind=nirf&from=${from - 5}&to=${to}`}>CSV</a></form>
        <Section flush>{rows.length ? (
          <Table head={[{ label: "Batch" }, { label: "Graduated (verified)", right: true }, { label: "Higher studies", right: true }, { label: "Employed", right: true }, { label: "Not recorded", right: true }]}>
            {rows.map((x) => <tr key={x.batch}><td className={td}>{x.batch}</td><td className={`${td} text-right tabular-nums`}>{x.graduated}</td><td className={`${td} text-right tabular-nums`}>{x.higher_studies}</td><td className={`${td} text-right tabular-nums`}>{x.employed}</td><td className={`${td} text-right tabular-nums`}>{x.unknown}</td></tr>)}
          </Table>) : <Empty>No verified alumni in these batches.</Empty>}</Section>
      </>
    );
  }

  return (
    <div>
      <PageHeader title="Reports" sub="Counts from what the network holds, for the office and for NAAC and NIRF submissions" />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line" aria-label="Reports">
        {TABS.map(([k, label]) => <Link key={k} href={`/office/reports?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] ${tab === k ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-text-2 hover:text-cx-text"}`}>{label}</Link>)}
      </nav>
      {body}
    </div>
  );
}
