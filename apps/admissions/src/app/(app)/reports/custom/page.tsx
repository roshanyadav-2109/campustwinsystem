import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { PageHeader, Section, Table, td, tdHide, Chip, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { ReportTabs } from "../report-tabs";
import { Builder } from "./builder";
import { ReportResult } from "./result";
import { saveReport } from "./actions";
import { decodeSpec, encodeSpec, DATASETS, type Col, type Result } from "./spec";
import { onPhone } from "@/phone/on-phone";
import { PhoneSaved } from "@/phone/reports/saved";
import { PhoneResult } from "@/phone/reports/result";

export const metadata = { title: "Make a report" };
export const dynamic = "force-dynamic";
type Saved = { id: number; name: string; chart: string; shared: boolean; schedule: string; mine: boolean };
const SCHEDULE: Record<string, string> = { daily: "Emailed daily", weekly: "Emailed Mondays", monthly: "Emailed on the 1st" };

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
  const save = r && (
    <Panel button="Save report" title={`Save ${(DATASETS.find(([k]) => k === spec?.dataset)?.[1] ?? "").toLowerCase()} report`}>
      <ActionForm action={saveReport} className="space-y-3">
        <input type="hidden" name="s" value={s} />
        <div><label htmlFor="r-name" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="r-name" name="name" required maxLength={80} className={inputCls} /></div>
        <div><label htmlFor="r-chart" className={labelCls}>Chart</label><select id="r-chart" name="chart" defaultValue={spec?.group_by ? "bar" : "table"} className={inputCls}><option value="table">Table only</option><option value="bar">Bars</option><option value="line">Line</option></select></div>
        {ctx.isHead && <div><label htmlFor="r-when" className={labelCls}>Email it</label><select id="r-when" name="schedule" defaultValue="none" className={inputCls}><option value="none">No</option><option value="daily">Every morning</option><option value="weekly">Every Monday</option><option value="monthly">On the 1st of each month</option></select></div>}
        {ctx.isHead && <div><label htmlFor="r-to" className={labelCls}>To (office emails, commas)</label><input id="r-to" name="send_to" className={inputCls} /></div>}
        <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="shared" className="h-4 w-4 accent-[#1f74dd]" /> Share with the office</label>
        <Submit className={btnPrimary} pending="Saving">Save</Submit>
      </ActionForm>
    </Panel>
  );
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Reports"><YearPicker />{save}</PageHeader>
      <ReportTabs />
      <div className="space-y-4">
        {phone && list.length > 0 && <PhoneSaved list={list} schedule={SCHEDULE} />}
        {!phone && list.length > 0 && (
          <Section title="Saved reports" flush>
            <Table head={[{ label: "Name" }, { label: "Email", hide: true }, { label: "Shared" }]}>
              {list.map((x) => (
                <tr key={x.id}>
                  <td className={`${td} font-medium`}><Link href={`/reports/custom/${x.id}`} className={linkCls}>{x.name}</Link></td>
                  <td className={tdHide}>{SCHEDULE[x.schedule] ? <Chip tone="info">{SCHEDULE[x.schedule]}</Chip> : <span className="text-cx-faint">No</span>}</td>
                  <td className={td}>{!x.mine ? <Chip tone="violet">Shared with you</Chip> : x.shared ? <Chip tone="ok">Office</Chip> : <Chip tone="off">Only you</Chip>}</td>
                </tr>
              ))}
            </Table>
          </Section>
        )}
        <Section title="Make a report"><Builder cols={(cols ?? {}) as Record<string, Record<string, Col>>} initial={spec} /></Section>
        {run.error && <p role="alert" className="text-[13.5px] text-cx-bad">{friendly(run.error.message)}</p>}
        {phone && r && <PhoneResult r={r} export={<a href={`/reports/custom/csv?s=${s}`} className={linkCls}>Export</a>} />}
        {!phone && r && <ReportResult r={r} chart={spec?.group_by ? (spec.group_by === "month" || spec.group_by === "date" ? "line" : "bar") : "table"} csv={`/reports/custom/csv?s=${s}`} csvCls={btnGhost} />}
      </div>
    </div>
  );
}
