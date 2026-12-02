import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { DRIVE_KIND, JOB_KIND, PUBLIC_MODE, istValue } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

export type DriveRow = { id?: number; company_id?: number; title?: string | null; kind?: string; starts_on?: string | null; ends_on?: string | null; venue?: string | null;
  registration_deadline?: string | null; public_mode?: string; instructions?: string | null };

// A placement drive (new or edit). Times are India time.
export function DriveForm({ action, d, companies, companyId, submit }: {
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>; d?: DriveRow; companies?: { id: number; name: string }[]; companyId?: number | null; submit: string;
}) {
  const v = (x: unknown) => (x == null ? "" : String(x));
  return (
    <ActionForm action={action} reset={!d?.id} className="grid gap-3 sm:grid-cols-4">
      {d?.id && <input type="hidden" name="id" value={d.id} />}
      {!d?.id && companies && (
        <div className="sm:col-span-2"><label className={labelCls}>Company</label>
          <select name="company" required defaultValue={companyId ?? ""} className={inputCls}><option value="" disabled>Choose</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      )}
      <div className="sm:col-span-2"><label className={labelCls}>Title (optional)</label><input name="title" maxLength={200} defaultValue={v(d?.title)} className={inputCls} placeholder="Campus drive 2026" /></div>
      <div><label className={labelCls}>Kind</label><select name="kind" defaultValue={d?.kind ?? "on_campus"} className={inputCls}>{Object.entries(DRIVE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls}>From</label><input name="starts_on" type="date" defaultValue={v(d?.starts_on)} className={inputCls} /></div>
      <div><label className={labelCls}>To</label><input name="ends_on" type="date" defaultValue={v(d?.ends_on)} className={inputCls} /></div>
      <div><label className={labelCls}>Registration closes (India time)</label><input name="registration_deadline" type="datetime-local" defaultValue={istValue(d?.registration_deadline)} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls}>Venue</label><input name="venue" maxLength={200} defaultValue={v(d?.venue)} className={inputCls} placeholder="Main auditorium" /></div>
      <div className="sm:col-span-2"><label className={labelCls}>Public page</label>
        <select name="public_mode" defaultValue={d?.public_mode ?? "off"} className={inputCls}>{Object.entries(PUBLIC_MODE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <p className="mt-1 text-[12px] text-cx-muted">Outside registration is only for pool and off-campus drives. Your own students always apply after signing in.</p></div>
      {!d?.id && (
        <fieldset className="grid gap-3 rounded-md border border-cx-line p-3 sm:col-span-4 sm:grid-cols-4">
          <legend className="px-1 text-[12.5px] font-medium text-cx-text-2">First job in this drive (optional; more can be added on the drive page)</legend>
          <div className="sm:col-span-2"><label className={labelCls}>Job title</label><input name="job_title" maxLength={200} className={inputCls} placeholder="Software engineer" /></div>
          <div><label className={labelCls}>Kind</label><select name="job_kind" defaultValue="job" className={inputCls}>{Object.entries(JOB_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className={labelCls}>CTC a year (or stipend a month)</label><input name="job_pay" type="number" min={0} step="1" className={inputCls} /></div>
        </fieldset>
      )}
      <div className="sm:col-span-4"><label className={labelCls}>Instructions for students</label><textarea name="instructions" rows={3} maxLength={5000} defaultValue={v(d?.instructions)} className={inputCls} /></div>
      <div className="sm:col-span-4"><Submit className={btnPrimary}>{submit}</Submit></div>
    </ActionForm>
  );
}
