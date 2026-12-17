import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ReportTabs } from "../report-tabs";
import { Builder } from "./builder";
import { ReportResult } from "./result";
import { saveReport } from "./actions";
import { decodeSpec, encodeSpec, type Col, type Result } from "./spec";

export const metadata = { title: "Make a report" };
export const dynamic = "force-dynamic";
type Saved = { id: number; name: string; chart: string; shared: boolean; schedule: string; mine: boolean };
const SCHEDULE: Record<string, string> = { none: "", daily: "emailed daily", weekly: "emailed Mondays", monthly: "emailed on the 1st" };

// Make your own report (1059): build, show, download, save, share and schedule.
export default async function Custom({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const ctx = await requireOffice();
  const db = loose(ctx.db);
  const spec = decodeSpec((await searchParams).s);
  const [{ data: cols }, { data: saved }, run] = await Promise.all([
    db.rpc("report_columns"), db.rpc("reports_mine", { p_org: ctx.org.id }),
    spec ? db.rpc("report_run", { p_org: ctx.org.id, spec }) : Promise.resolve({ data: null, error: null }),
  ]);
  const list = (saved ?? []) as Saved[];
  const r = run.data as Result | null;
  const s = spec ? encodeSpec(spec) : "";
  return (
    <div>
      <PageHeader title="Reports" sub="Make your own: pick what to count, the columns and filters, then save it, share it or have it emailed." />
      <ReportTabs />
      <div className="space-y-4">
        {list.length > 0 && (
          <Section title="Saved reports" flush>
            <ul className="divide-y divide-cx-line">{list.map((x) => (
              <li key={x.id} className="px-5 py-2.5 text-[13.5px]"><Link href={`/reports/custom/${x.id}`} className={linkCls}>{x.name}</Link>
                <span className="ml-2 text-[12.5px] text-cx-muted">{[x.mine ? "" : "shared with you", x.shared && x.mine ? "shared" : "", SCHEDULE[x.schedule]].filter(Boolean).join(" · ")}</span></li>
            ))}</ul>
          </Section>
        )}
        <Section title="Make a report"><Builder cols={(cols ?? {}) as Record<string, Record<string, Col>>} initial={spec} /></Section>
        {run.error && <p role="alert" className="text-[13.5px] text-cx-bad">{friendly(run.error.message)}</p>}
        {r && <ReportResult r={r} chart={spec?.group_by ? (spec.group_by === "month" || spec.group_by === "date" ? "line" : "bar") : "table"} csv={`/reports/custom/csv?s=${s}`} />}
        {r && (
          <Section title="Save this report">
            <ActionForm action={saveReport} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="s" value={s} />
              <div><label className={labelCls}>Name *</label><input name="name" required maxLength={80} className={inputCls} /></div>
              <div><label className={labelCls}>Chart</label><select name="chart" defaultValue={spec?.group_by ? "bar" : "table"} className={inputCls}><option value="table">Table only</option><option value="bar">Bars</option><option value="line">Line</option></select></div>
              {ctx.isHead && <div><label className={labelCls}>Email it</label><select name="schedule" defaultValue="none" className={inputCls}><option value="none">No</option><option value="daily">Every morning</option><option value="weekly">Every Monday</option><option value="monthly">On the 1st of each month</option></select></div>}
              {ctx.isHead && <div><label className={labelCls}>To (office emails, commas)</label><input name="send_to" className={inputCls} /></div>}
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="shared" className="h-4 w-4 accent-cx-text" /> Share with the office</label>
              <div><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
            </ActionForm>
          </Section>
        )}
        {!r && !run.error && list.length === 0 && <Section><Empty>Build a report above and press Show.</Empty></Section>}
      </div>
    </div>
  );
}
