import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { JOB_KIND, WORK_MODE } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

export type JobRow = { id?: number; company_id?: number; drive_id?: number | null; kind?: string; title?: string; location?: string | null; work_mode?: string;
  ctc_min?: number | null; ctc_max?: number | null; stipend?: number | null; bond_months?: number | null; joining_date?: string | null; openings?: number | null;
  description?: string | null; referral_note?: string | null };

// A job or internship (new or edit). CTC is annual in rupees; stipend is monthly.
export function DriveJobForm({ action, j, companies, drives, companyId, driveId, submit }: {
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>; j?: JobRow; companies?: { id: number; name: string }[];
  drives: { id: number; label: string; company_id: number }[]; companyId?: number | null; driveId?: number | null; submit: string;
}) {
  const v = (x: unknown) => (x == null ? "" : String(x));
  const cid = j?.company_id ?? companyId ?? null;
  const ds = cid ? drives.filter((d) => d.company_id === cid) : drives;
  return (
    <ActionForm action={action} reset={!j?.id} className="grid gap-3 sm:grid-cols-4">
      {j?.id && <input type="hidden" name="id" value={j.id} />}
      {!j?.id && companies && (
        <div className="sm:col-span-2"><label className={labelCls}>Company</label>
          <select name="company" required defaultValue={companyId ?? ""} className={inputCls}><option value="" disabled>Choose</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      )}
      <div className="sm:col-span-2"><label className={labelCls}>Title</label><input name="title" required maxLength={200} defaultValue={v(j?.title)} className={inputCls} placeholder="Software engineer" /></div>
      <div><label className={labelCls}>Kind</label><select name="kind" defaultValue={j?.kind ?? "job"} className={inputCls}>{Object.entries(JOB_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>Drive</label>
        <select name="drive_id" defaultValue={v(j?.drive_id ?? driveId)} className={inputCls}><option value="">Not in a drive (apply any time while open)</option>{ds.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></div>
      <div><label className={labelCls}>Location</label><input name="location" maxLength={200} defaultValue={v(j?.location)} className={inputCls} /></div>
      <div><label className={labelCls}>Work mode</label><select name="work_mode" defaultValue={j?.work_mode ?? "onsite"} className={inputCls}>{Object.entries(WORK_MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>CTC from (rupees a year)</label><input name="ctc_min" type="number" min={0} step="1" defaultValue={v(j?.ctc_min)} className={inputCls} /></div>
      <div><label className={labelCls}>CTC up to (rupees a year)</label><input name="ctc_max" type="number" min={0} step="1" defaultValue={v(j?.ctc_max)} className={inputCls} /></div>
      <div><label className={labelCls}>Stipend (rupees a month)</label><input name="stipend" type="number" min={0} step="1" defaultValue={v(j?.stipend)} className={inputCls} /></div>
      <div><label className={labelCls}>Bond (months)</label><input name="bond_months" type="number" min={0} max={120} defaultValue={v(j?.bond_months)} className={inputCls} /></div>
      <div><label className={labelCls}>Joining date</label><input name="joining_date" type="date" defaultValue={v(j?.joining_date)} className={inputCls} /></div>
      <div><label className={labelCls}>Openings</label><input name="openings" type="number" min={1} defaultValue={v(j?.openings)} className={inputCls} /></div>
      <div className="sm:col-span-4"><label className={labelCls}>Description</label><textarea name="description" rows={4} maxLength={10000} defaultValue={v(j?.description)} className={inputCls} /></div>
      <div className="sm:col-span-4"><label className={labelCls}>Referral note (an alumnus who referred this role; shown to the office)</label><input name="referral_note" maxLength={1000} defaultValue={v(j?.referral_note)} className={inputCls} /></div>
      <div className="sm:col-span-4"><Submit className={btnPrimary}>{submit}</Submit></div>
    </ActionForm>
  );
}
