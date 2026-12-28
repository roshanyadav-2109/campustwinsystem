import { PickField } from "@/components/picker";
import { peopleOptions } from "@/lib/options";
import { YearPicker } from "@/components/year-picker";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { counsellorsOf } from "@/lib/data";
import { todayIST } from "@/lib/format";
import { asDate } from "@/lib/reports";
import { PageHeader, Section, Table, td, tdHide, Empty, Meter, Chip, inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { Staff } from "@/components/people";
import { Filters } from "@/components/dash/filter-box";
import { BarChart } from "@/components/dash/charts";
import { ReportTabs } from "../report-tabs";
import { DateRange } from "../parts";
import { saveTarget } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneCounsellors } from "@/phone/reports/counsellors";

export const metadata = { title: "Counsellors" };
export const dynamic = "force-dynamic";

type L = { user_id: string; name: string; leads: number; calls: number; connected: number; talk_minutes: number; applied: number; admitted: number; overdue: number;
  t_leads: number | null; t_calls: number | null; t_applications: number | null; t_admissions: number | null; rank: number };

const done = (n: number, target: number | null) => (target == null ? <span className="tabular-nums">{n}</span> : <Meter value={n} of={target} />);

// Counsellors over a period (this month unless dates are given): what they did against their targets. Heads set the targets.
export default async function Counsellors({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requireOffice();
  const sp = await searchParams;
  const from = asDate(sp.from), to = asDate(sp.to);
  const [{ data }, people] = await Promise.all([
    loose(ctx.db).rpc("leaderboard", { p_org: ctx.org.id, p_from: from, p_to: to }),
    ctx.isHead ? counsellorsOf(ctx) : Promise.resolve([]),
  ]);
  const rows = (data ?? []) as L[];
  const thisMonth = todayIST().slice(0, 7);
  const names = rows.slice(0, 6).map((r) => r.name), top = rows.slice(0, 6);
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Reports"><YearPicker />
        {ctx.isHead && (
          <Panel button="Set target" title="Set a target" className={btnPrimary}>
            <ActionForm action={saveTarget} reset className="space-y-3">
              <div><label htmlFor="t-user" className={labelCls}>Counsellor<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                <PickField id="t-user" name="user_id" required defaultValue="" className={inputCls} options={[["", "Choose", { icon: "team" }], ...peopleOptions(people)]} /></div>
              <div><label htmlFor="t-month" className={labelCls}>Month</label><input id="t-month" name="month" type="month" defaultValue={thisMonth} className={inputCls} />
                <p className="mt-1 text-[12.5px] text-cx-muted">Empty month means the whole session</p></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="t-leads" className={labelCls}>New enquiries</label><input id="t-leads" name="leads" type="number" min={0} className={inputCls} /></div>
                <div><label htmlFor="t-calls" className={labelCls}>Calls</label><input id="t-calls" name="calls" type="number" min={0} className={inputCls} /></div>
                <div><label htmlFor="t-apps" className={labelCls}>Applications</label><input id="t-apps" name="applications" type="number" min={0} className={inputCls} /></div>
                <div><label htmlFor="t-adm" className={labelCls}>Admissions</label><input id="t-adm" name="admissions" type="number" min={0} className={inputCls} /></div>
              </div>
              <Submit className={btnPrimary} pending="Saving">Save target</Submit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      <ReportTabs />
      <Filters>
        <DateRange action="/reports/counsellors" from={from} to={to} />
        {!from && !to && <span className="col-span-2 self-center"><Chip tone="info">This month</Chip></span>}
      </Filters>
      {phone && rows.length ? <PhoneCounsellors rows={rows} /> : rows.length ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Section title="Calls"><BarChart labels={names} series={[{ name: "Calls", colour: "#3b63ea", values: top.map((r) => r.calls) }, { name: "Connected", colour: "#16a765", values: top.map((r) => r.connected) }]} /></Section>
            <Section title="Results"><BarChart labels={names} series={[{ name: "New enquiries", colour: "#3b63ea", values: top.map((r) => r.leads) }, { name: "Applied", colour: "#f5a524", values: top.map((r) => r.applied) }, { name: "Admitted", colour: "#16a765", values: top.map((r) => r.admitted) }]} /></Section>
          </div>
          <Section flush className="pt-4">
            <Table head={[{ label: "Rank", width: "56px", hide: true }, { label: "Counsellor" }, { label: "New enquiries", hide: true }, { label: "Calls" }, { label: "Connected", right: true, hide: true }, { label: "Talk time", right: true, hide: true }, { label: "Applied", hide: true }, { label: "Admitted" }, { label: "Overdue", right: true, hide: true }]}>
              {rows.map((r) => (
                <tr key={r.user_id}>
                  <td className={`${tdHide} tabular-nums`}>{r.rank}</td>
                  <td className={`${td} font-medium`}><Staff name={r.name} /></td>
                  <td className={tdHide}>{done(r.leads, r.t_leads)}</td>
                  <td className={td}>{done(r.calls, r.t_calls)}</td>
                  <td className={`${tdHide} text-right tabular-nums`}>{r.connected}</td>
                  <td className={`${tdHide} whitespace-nowrap text-right tabular-nums`}>{r.talk_minutes} min</td>
                  <td className={tdHide}>{done(r.applied, r.t_applications)}</td>
                  <td className={td}>{done(r.admitted, r.t_admissions)}</td>
                  <td className={`${tdHide} text-right font-semibold tabular-nums ${r.overdue ? "text-cx-bad" : ""}`}>{r.overdue}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </>
      ) : <Section><Empty>No counsellors yet</Empty></Section>}
    </div>
  );
}
