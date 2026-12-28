import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { PageHeader, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ReportTabs } from "../../report-tabs";
import { ReportResult } from "../result";
import { saveReport, deleteReport } from "../actions";
import { encodeSpec, type Result, type Spec } from "../spec";
import { onPhone } from "@/phone/on-phone";
import { PhoneResult } from "@/phone/reports/result";

export const dynamic = "force-dynamic";
export const metadata = { title: "Report" };
type Saved = { id: number; name: string; spec: Spec; chart: string; shared: boolean; schedule: string; send_to: string[]; mine: boolean };

export default async function SavedReport({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.rpc("reports_mine", { p_org: ctx.org.id });
  const rep = ((data ?? []) as Saved[]).find((x) => x.id === Number(id));
  if (!rep) notFound();
  const run = await db.rpc("report_run", { p_org: ctx.org.id, spec: rep.spec });
  const s = encodeSpec(rep.spec);
  const canEdit = rep.mine || ctx.isHead;
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title={rep.name} back={{ href: "/reports/custom", label: "All reports" }}>
        <Link href={`/reports/custom?s=${s}`} className={btnGhost}>Change the report</Link>
        {canEdit && (
          <Panel button="Settings" title="Report settings">
            <ActionForm action={saveReport} className="space-y-3">
              <input type="hidden" name="id" value={rep.id} /><input type="hidden" name="s" value={s} />
              <div><label htmlFor="r-name" className={labelCls}>Name<span className="text-cx-bad" aria-hidden="true"> *</span></label><input id="r-name" name="name" required defaultValue={rep.name} className={inputCls} /></div>
              <div><label htmlFor="r-chart" className={labelCls}>Chart</label><select id="r-chart" name="chart" defaultValue={rep.chart} className={inputCls}><option value="table">Table only</option><option value="bar">Bars</option><option value="line">Line</option></select></div>
              {ctx.isHead && <div><label htmlFor="r-when" className={labelCls}>Email it</label><select id="r-when" name="schedule" defaultValue={rep.schedule} className={inputCls}><option value="none">No</option><option value="daily">Every morning</option><option value="weekly">Every Monday</option><option value="monthly">On the 1st of each month</option></select></div>}
              {ctx.isHead && <div><label htmlFor="r-to" className={labelCls}>To (office emails, commas)</label><input id="r-to" name="send_to" defaultValue={rep.send_to.join(", ")} className={inputCls} /></div>}
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="shared" defaultChecked={rep.shared} className="h-4 w-4 accent-[#1f74dd]" /> Share with the office</label>
              <Submit className={btnPrimary}>Save</Submit>
            </ActionForm>
            <ActionForm action={deleteReport} className="mt-5"><input type="hidden" name="id" value={rep.id} /><ConfirmSubmit className={btnQuiet} message="Remove this report?">Remove this report</ConfirmSubmit></ActionForm>
          </Panel>
        )}
      </PageHeader>
      <ReportTabs />
      {run.error ? <p role="alert" className="text-[13.5px] text-cx-bad">{friendly(run.error.message)}</p> : phone ? <PhoneResult r={run.data as Result} export={<a href={`/reports/custom/csv?id=${rep.id}`} className={linkCls}>Export</a>} /> : <ReportResult r={run.data as Result} chart={rep.chart} csv={`/reports/custom/csv?id=${rep.id}`} />}
    </div>
  );
}
