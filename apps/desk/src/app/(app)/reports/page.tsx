import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { resolvePeriod, PERIODS, fyStart } from "@/lib/reports";
import { minutesText } from "@/lib/sla";
import { todayIST, fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputBase, btnGhost, btnPrimary, linkCls } from "@/components/ui";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

type Sp = { period?: string; from?: string; to?: string; by?: string };
const BY: [string, string][] = [["day", "Day"], ["type", "Request type"], ["category", "Subject"], ["team", "Team"], ["campus", "Campus"], ["kind", "Kind"]];
const KIND: Record<string, string> = { request: "Requests", complaint: "Complaints", grievance: "Grievances", incident: "Incidents" };
type Row = Record<string, string | number | null>;

export default async function Reports({ searchParams }: { searchParams: Promise<Sp> }) {
  const sp = await searchParams;
  const ctx = await getCtx();
  const l = loose(ctx.db);
  const org = ctx.org.id;
  const { data: allowed } = await l.rpc("_can_report", { p_org: org });
  if (!allowed) {
    return (
      <div>
        <PageHeader title="Reports" />
        <Section><p className="text-[13.5px] text-cx-text-2">Reports are for desk admins, team leads and people given the viewer role. Ask your desk admin if you need them.</p></Section>
      </div>
    );
  }
  const per = resolvePeriod(sp);
  const by = BY.some(([k]) => k === sp.by) ? sp.by! : "type";
  const a = { p_org: org, p_from: per.from, p_to: per.to };
  const get = async (fn: string, args: Record<string, unknown>) => { const r = await l.rpc(fn, args); return r.error ? null : r.data; };
  const [summary, volume, ageing, times, sla, breaches, hidden, workload, csat, stat, mailAddr] = await Promise.all([
    get("report_summary", a), get("report_volume", { ...a, p_by: by }), get("report_ageing", { p_org: org }), get("report_times", { ...a, p_by: "type" }),
    get("report_sla", a), get("report_breaches", { ...a, p_limit: 50 }), get("report_breaches_hidden", a), get("report_workload", { p_org: org }),
    get("report_csat", a), get("report_statutory", a), get("report_mail_address", a),
  ]);
  const ma = (mailAddr ?? []) as Row[];
  const s = (summary ?? {}) as Record<string, number | null>;
  const vol = (volume ?? []) as Row[], age = (ageing ?? []) as Row[], tm = (times ?? []) as Row[], sl = (sla ?? []) as Row[], br = (breaches ?? []) as Row[];
  const wl = (workload ?? []) as Row[], cs = (csat ?? []) as Row[];
  const st = (stat ?? {}) as { received?: number; open?: number; overdue?: number; closed?: number; avg_days?: number | null; confidential?: number; appeals?: number; stages?: { stage: string; open: number; overdue: number }[] };
  const reopenPct = s.resolved_total_for_reopen ? Math.round((100 * (s.reopened ?? 0)) / s.resolved_total_for_reopen) : null;
  const q = (r: string, extra = "") => `/api/report-export?r=${r}&from=${per.from}&to=${per.to}${extra}`;
  const att = (clock: string) => sl.find((x) => x.clock === clock)?.attainment;
  const none = (v: unknown, f: (n: number) => string) => (v === null || v === undefined ? "None yet" : f(Number(v)));

  return (
    <div>
      <PageHeader title="Reports" sub={`${per.label} (${per.from} to ${per.to}), India time`}>
        <PrintButton className={btnGhost} />
      </PageHeader>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 print:hidden">
        <div><label htmlFor="period" className="mb-1 block text-[12.5px] font-medium text-cx-text-2">Period</label>
          <select id="period" name="period" defaultValue={per.key} className={inputBase}>{PERIODS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
        <div><label htmlFor="from" className="mb-1 block text-[12.5px] font-medium text-cx-text-2">From</label><input id="from" name="from" type="date" defaultValue={per.from} className={inputBase} /></div>
        <div><label htmlFor="to" className="mb-1 block text-[12.5px] font-medium text-cx-text-2">To</label><input id="to" name="to" type="date" defaultValue={per.to} className={inputBase} /></div>
        <input type="hidden" name="by" value={by} />
        <button className={btnPrimary}>Show</button>
        <span className="pb-1.5 text-[12.5px] text-cx-muted">Dates apply when the period is &quot;Custom dates&quot;.</span>
      </form>

      <div className={kpiStrip}>
        <Kpi label="Received" value={s.received ?? 0} sub={`${s.open_now ?? 0} open now`} />
        <Kpi label="Resolved" value={s.resolved ?? 0} />
        <Kpi label="First reply, typical" value={none(s.respond_median, minutesText)} sub={s.respond_p90 != null ? `9 in 10 within ${minutesText(s.respond_p90)}` : undefined} />
        <Kpi label="Resolution, typical" value={none(s.resolve_median, minutesText)} sub={s.resolve_p90 != null ? `9 in 10 within ${minutesText(s.resolve_p90)}` : undefined} />
        <Kpi label="Replied on time" value={att("First response") == null ? "None yet" : `${att("First response")}%`} />
        <Kpi label="Resolved on time" value={att("Resolution") == null ? "None yet" : `${att("Resolution")}%`} />
        <Kpi label="Reopened" value={reopenPct === null ? "None yet" : `${reopenPct}%`} />
        <Kpi label="Satisfaction" value={s.csat_avg == null ? "No ratings" : `${s.csat_avg} of 5`} sub={s.csat_n ? `${s.csat_n} ratings` : undefined} />
      </div>
      <p className="-mt-2 mb-4 text-[12.5px] text-cx-muted">Times are working minutes of each request&apos;s service-level policy (round the clock where the policy has no working hours). Confidential cases are counted in every total but never listed.</p>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title="Volume" right={<a className={linkCls + " text-[13px]"} href={q("volume", `&by=${by}`)}>Download CSV</a>} flush
          desc={undefined}>
          <div className="flex flex-wrap gap-1.5 border-b border-cx-line px-5 py-2.5 print:hidden">
            {BY.map(([k, t]) => (
              <a key={k} href={`?period=${per.key}&from=${per.from}&to=${per.to}&by=${k}`} aria-current={k === by ? "true" : undefined}
                className={`rounded-md px-2 py-1 text-[13px] ${k === by ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:bg-cx-raised"}`}>{t}</a>
            ))}
          </div>
          {vol.length ? (
            <Table head={[{ label: BY.find(([k]) => k === by)?.[1] ?? "" }, { label: "Received", right: true }, { label: "Resolved", right: true }]}>
              {vol.map((r) => (
                <tr key={String(r.bucket)}><td className={td}>{by === "kind" ? KIND[String(r.bucket)] ?? r.bucket : r.bucket}</td><td className={`${td} text-right tabular-nums`}>{r.received}</td><td className={`${td} text-right tabular-nums`}>{r.resolved}</td></tr>
              ))}
            </Table>
          ) : <Empty>Nothing in this period.</Empty>}
        </Section>

        <Section title="How old the open requests are" right={<a className={linkCls + " text-[13px]"} href="/api/report-export?r=ageing">Download CSV</a>} flush>
          <Table head={[{ label: "Age" }, { label: "Open", right: true }, { label: "Past deadline", right: true }]}>
            {age.map((r) => <tr key={String(r.bucket)}><td className={td}>{r.bucket}</td><td className={`${td} text-right tabular-nums`}>{r.tickets}</td><td className={`${td} text-right tabular-nums`}>{r.overdue}</td></tr>)}
          </Table>
        </Section>

        <Section title="Reply and resolution times by type" right={<a className={linkCls + " text-[13px]"} href={q("times")}>Download CSV</a>} flush>
          {tm.length ? (
            <Table head={[{ label: "Type" }, { label: "Reply, typical", right: true }, { label: "Reply, 9 in 10", right: true }, { label: "Resolve, typical", right: true }, { label: "Resolve, 9 in 10", right: true }]}>
              {tm.map((r) => (
                <tr key={String(r.bucket)}><td className={td}>{r.bucket}</td>
                  <td className={`${td} text-right`}>{minutesText(r.respond_median as number | null)}</td><td className={`${td} text-right`}>{minutesText(r.respond_p90 as number | null)}</td>
                  <td className={`${td} text-right`}>{minutesText(r.resolve_median as number | null)}</td><td className={`${td} text-right`}>{minutesText(r.resolve_p90 as number | null)}</td></tr>
              ))}
            </Table>
          ) : <Empty>No requests in this period.</Empty>}
        </Section>

        <Section title="Service levels" right={<a className={linkCls + " text-[13px]"} href={q("sla")}>Download CSV</a>} flush>
          {sl.length ? (
            <Table head={[{ label: "Clock" }, { label: "Met", right: true }, { label: "Missed", right: true }, { label: "Still running", right: true }, { label: "Met", right: true }]}>
              {sl.map((r) => <tr key={String(r.clock)}><td className={td}>{r.clock}</td><td className={`${td} text-right tabular-nums`}>{r.met}</td><td className={`${td} text-right tabular-nums`}>{r.breached}</td><td className={`${td} text-right tabular-nums`}>{r.running}</td><td className={`${td} text-right tabular-nums`}>{r.attainment == null ? "" : `${r.attainment}%`}</td></tr>)}
            </Table>
          ) : <Empty>No data.</Empty>}
        </Section>
      </div>

      <div className="mt-4 space-y-4">
        <Section title="Missed deadlines" desc="Worst first. Up to 50 are shown; the download has up to 500." right={<a className={linkCls + " text-[13px]"} href={q("breaches")}>Download CSV</a>} flush>
          {br.length ? (
            <Table head={[{ label: "Request" }, { label: "Deadline" }, { label: "Due" }, { label: "Late by", right: true }, { label: "Status" }, { label: "Team" }]}>
              {br.map((r) => (
                <tr key={`${r.ticket_id}${r.clock}`}>
                  <td className={td}><a className={linkCls} href={`/tickets/${r.ticket_id}`}>{r.ref}</a><span className="block max-w-[28ch] truncate text-[12.5px] text-cx-muted">{r.subject}</span></td>
                  <td className={td}>{r.clock}</td><td className={`${td} whitespace-nowrap`}>{fmtWhen(r.due as string)}</td>
                  <td className={`${td} text-right`}>{minutesText(r.late_minutes as number)}</td><td className={td}>{r.status}</td><td className={td}>{r.team}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No missed deadlines in this period.</Empty>}
          {Number(hidden ?? 0) > 0 && <p className="border-t border-cx-line px-5 py-2.5 text-[13px] text-cx-muted">{String(hidden)} more missed deadline{Number(hidden) === 1 ? "" : "s"} belong to cases you do not have access to. They are included in the totals above.</p>}
        </Section>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title="Who is carrying what" right={<a className={linkCls + " text-[13px]"} href="/api/report-export?r=workload">Download CSV</a>} flush>
            {wl.length ? (
              <Table head={[{ label: "Person" }, { label: "Open", right: true }, { label: "Past deadline", right: true }, { label: "Resolved, 30 days", right: true }, { label: "Resolve, typical", right: true }]}>
                {wl.map((r) => <tr key={String(r.user_id)}><td className={td}>{r.email}</td><td className={`${td} text-right tabular-nums`}>{r.open_tickets}</td><td className={`${td} text-right tabular-nums`}>{r.overdue}</td><td className={`${td} text-right tabular-nums`}>{r.resolved_30d}</td><td className={`${td} text-right`}>{minutesText(r.resolve_median as number | null)}</td></tr>)}
              </Table>
            ) : <Empty>No assigned requests.</Empty>}
          </Section>
          <Section title="Satisfaction by week" right={<a className={linkCls + " text-[13px]"} href={q("csat")}>Download CSV</a>} flush>
            {cs.length ? (
              <Table head={[{ label: "Week of" }, { label: "Ratings", right: true }, { label: "Average", right: true }, { label: "2 or lower", right: true }]}>
                {cs.map((r) => <tr key={String(r.week)}><td className={td}>{r.week}</td><td className={`${td} text-right tabular-nums`}>{r.ratings}</td><td className={`${td} text-right tabular-nums`}>{r.average}</td><td className={`${td} text-right tabular-nums`}>{r.low}</td></tr>)}
              </Table>
            ) : <Empty>No ratings in this period. Requesters rate a request on their tracking page once it is resolved.</Empty>}
          </Section>
        </div>

        {ma.some((r) => Number(r.mails) > 0 || Number(r.requests) > 0) && (
          <Section title="Email by inbound address" desc="Mail received on each address, and the requests it became. Sorted by rule means a keyword rule picked the queue; to triage means no rule matched. Confidential addresses show counts only." flush>
            <Table head={[{ label: "Address" }, { label: "Mails", right: true }, { label: "Held", right: true }, { label: "Ignored", right: true }, { label: "Requests", right: true }, { label: "Open now", right: true }, { label: "Sorted by rule", right: true }, { label: "To triage", right: true }]}>
              {ma.filter((r) => Number(r.mails) > 0 || Number(r.requests) > 0 || Number(r.open_now) > 0).map((r) => (
                <tr key={String(r.address)}><td className={td}>{r.address}<span className="block text-[12.5px] text-cx-muted">{r.label}{r.confidential ? ", confidential" : ""}</span></td>
                  <td className={`${td} text-right tabular-nums`}>{r.mails}</td><td className={`${td} text-right tabular-nums`}>{r.held}</td><td className={`${td} text-right tabular-nums`}>{r.ignored}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.requests}</td><td className={`${td} text-right tabular-nums`}>{r.open_now}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.by_rule}</td><td className={`${td} text-right tabular-nums`}>{r.to_triage}</td></tr>
              ))}
            </Table>
          </Section>
        )}

        <Section title="Grievances and statutory cases" desc="Grievance-type requests, confidential cases and committee cases, counted in full. Cases are never listed here."
          right={<span className="flex gap-3 text-[13px]"><a className={linkCls} href={q("statutory")}>Download CSV</a><a className={linkCls} href={`/api/report-export?r=annual&fy=${fyStart(todayIST())}`}>Annual report CSV</a></span>}>
          <div className={kpiStrip + " !mb-0"}>
            <Kpi label="Received" value={st.received ?? 0} />
            <Kpi label="Open" value={st.open ?? 0} />
            <Kpi label="Past deadline" value={st.overdue ?? 0} />
            <Kpi label="Closed" value={st.closed ?? 0} sub={st.avg_days != null ? `${st.avg_days} days on average` : undefined} />
            <Kpi label="Appeals" value={st.appeals ?? 0} />
            <Kpi label="Confidential" value={st.confidential ?? 0} />
          </div>
          {st.stages && st.stages.length > 0 && (
            <div className="mt-4"><p className="mb-1 text-[12.5px] font-medium text-cx-text-2">Open cases by stage</p>
              <ul className="divide-y divide-cx-line rounded-md border border-cx-line">
                {st.stages.map((x) => <li key={x.stage} className="flex justify-between px-3 py-2 text-[13.5px]"><span className="text-cx-text">{x.stage}</span><span className="tabular-nums text-cx-text-2">{x.open}{x.overdue ? `, ${x.overdue} past deadline` : ""}</span></li>)}
              </ul></div>
          )}
        </Section>
      </div>
    </div>
  );
}
