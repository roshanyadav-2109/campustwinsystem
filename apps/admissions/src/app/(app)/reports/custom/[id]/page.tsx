import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { PageHeader, Section, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ReportTabs } from "../../report-tabs";
import { ReportResult } from "../result";
import { saveReport, deleteReport } from "../actions";
import { encodeSpec, type Result, type Spec } from "../spec";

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
  return (
    <div>
      <PageHeader title={rep.name} sub="A saved report, run now.">
        <Link href={`/reports/custom?s=${s}`} className={btnGhost}>Change the report</Link>
        <Link href="/reports/custom" className={btnGhost}>All reports</Link>
      </PageHeader>
      <ReportTabs />
      <div className="space-y-4">
        {run.error ? <p role="alert" className="text-[13.5px] text-cx-bad">{friendly(run.error.message)}</p> : <ReportResult r={run.data as Result} chart={rep.chart} csv={`/reports/custom/csv?id=${rep.id}`} />}
        {canEdit && (
          <Section title="Settings">
            <ActionForm action={saveReport} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={rep.id} /><input type="hidden" name="s" value={s} />
              <div><label className={labelCls}>Name *</label><input name="name" required defaultValue={rep.name} className={inputCls} /></div>
              <div><label className={labelCls}>Chart</label><select name="chart" defaultValue={rep.chart} className={inputCls}><option value="table">Table only</option><option value="bar">Bars</option><option value="line">Line</option></select></div>
              {ctx.isHead && <div><label className={labelCls}>Email it</label><select name="schedule" defaultValue={rep.schedule} className={inputCls}><option value="none">No</option><option value="daily">Every morning</option><option value="weekly">Every Monday</option><option value="monthly">On the 1st of each month</option></select></div>}
              {ctx.isHead && <div><label className={labelCls}>To (office emails, commas)</label><input name="send_to" defaultValue={rep.send_to.join(", ")} className={inputCls} /></div>}
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="shared" defaultChecked={rep.shared} className="h-4 w-4 accent-cx-text" /> Share with the office</label>
              <div><Submit className={btnPrimary}>Save</Submit></div>
            </ActionForm>
            <ActionForm action={deleteReport} className="mt-3"><input type="hidden" name="id" value={rep.id} /><ConfirmSubmit className={btnQuiet} message="Remove this report?">Remove this report</ConfirmSubmit></ActionForm>
          </Section>
        )}
      </div>
    </div>
  );
}
