import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { counsellorsOf } from "@/lib/data";
import { todayIST } from "@/lib/format";
import { asDate } from "@/lib/reports";
import { PageHeader, Section, Table, td, Empty, inputBase, inputCls, labelCls, btnGhost, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Progress } from "@/components/progress";
import { ReportTabs } from "../report-tabs";
import { saveTarget } from "../actions";

export const metadata = { title: "Counsellors" };
export const dynamic = "force-dynamic";

type L = { user_id: string; name: string; leads: number; calls: number; connected: number; talk_minutes: number; applied: number; admitted: number; overdue: number;
  t_leads: number | null; t_calls: number | null; t_applications: number | null; t_admissions: number | null; rank: number };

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
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" sub={from || to ? "The dates you chose." : "This month. Targets are the ones set for the month, or for the whole cycle."} />
      <ReportTabs />
      <form className="flex flex-wrap items-end gap-2" action="/reports/counsellors">
        <div><label htmlFor="from" className="mb-1 block text-[12px] text-cx-muted">From</label><input id="from" name="from" type="date" defaultValue={from ?? ""} className={inputBase} /></div>
        <div><label htmlFor="to" className="mb-1 block text-[12px] text-cx-muted">Until</label><input id="to" name="to" type="date" defaultValue={to ?? ""} className={inputBase} /></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {rows.length ? (
          <Table head={[{ label: "#", right: true }, { label: "Counsellor" }, { label: "New enquiries" }, { label: "Calls" }, { label: "Connected", right: true }, { label: "Talk time", right: true }, { label: "Applied" }, { label: "Admitted" }, { label: "Overdue", right: true }]}>
            {rows.map((r) => (
              <tr key={r.user_id} className="align-top">
                <td className={`${td} text-right tabular-nums`}>{r.rank}</td>
                <td className={td}>{r.name}</td>
                <td className={td}><Progress done={r.leads} target={r.t_leads} label="enquiries" /></td>
                <td className={td}><Progress done={r.calls} target={r.t_calls} label="calls" /></td>
                <td className={`${td} text-right tabular-nums`}>{r.connected}</td>
                <td className={`${td} text-right tabular-nums`}>{r.talk_minutes} min</td>
                <td className={td}><Progress done={r.applied} target={r.t_applications} label="applications" /></td>
                <td className={td}><Progress done={r.admitted} target={r.t_admissions} label="admissions" /></td>
                <td className={`${td} text-right tabular-nums ${r.overdue ? "text-cx-bad" : ""}`}>{r.overdue}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No counsellors yet.</Empty>}
      </Section>
      {ctx.isHead && (
        <Section title="Set a target" desc="A month's target, or leave the month empty for the whole cycle. Leave a number empty for no target on it.">
          <ActionForm action={saveTarget} reset className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label htmlFor="t-user" className={labelCls}>Counsellor<span className="text-cx-bad" aria-hidden="true"> *</span></label>
                <select id="t-user" name="user_id" required defaultValue="" className={inputCls}><option value="">Choose</option>{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.name}</option>)}</select></div>
              <div><label htmlFor="t-month" className={labelCls}>Month</label><input id="t-month" name="month" type="month" defaultValue={thisMonth} className={inputCls} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div><label htmlFor="t-leads" className={labelCls}>New enquiries</label><input id="t-leads" name="leads" type="number" min={0} className={inputCls} /></div>
              <div><label htmlFor="t-calls" className={labelCls}>Calls</label><input id="t-calls" name="calls" type="number" min={0} className={inputCls} /></div>
              <div><label htmlFor="t-apps" className={labelCls}>Applications</label><input id="t-apps" name="applications" type="number" min={0} className={inputCls} /></div>
              <div><label htmlFor="t-adm" className={labelCls}>Admissions</label><input id="t-adm" name="admissions" type="number" min={0} className={inputCls} /></div>
            </div>
            <Submit className={btnPrimary} pending="Saving">Save target</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
