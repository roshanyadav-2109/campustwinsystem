import { KINDS, VIS_LABEL, toLocalInput } from "@/lib/events";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import type { ActionResult } from "@/components/action-form";

export type EventFormValues = {
  id?: number; title?: string; kind?: string; description?: string | null; venue?: string | null; starts_at?: string; ends_at?: string | null;
  reg_opens_at?: string | null; reg_closes_at?: string | null; capacity?: number | null; max_guests?: number; waitlist?: boolean; visibility?: string;
  chapter_id?: number | null; batch_year?: number | null; status?: string; online_url?: string | null;
};

// One form for a new event and for editing one. `meetOn` shows the Meet / Teams choice (only when the institution has connected an account).
export function EventForm({ action, v = {}, chapters, meetOn, submit }: {
  action: (p: ActionResult, f: FormData) => Promise<ActionResult>; v?: EventFormValues; chapters: { id: number; name: string }[];
  meetOn: { google: boolean; teams: boolean }; submit: string;
}) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      {v.id && <input type="hidden" name="id" value={v.id} />}
      <div className="sm:col-span-2"><label className={labelCls} htmlFor="title">Title</label><input id="title" name="title" required maxLength={160} defaultValue={v.title ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="kind">Type</label>
        <select id="kind" name="kind" defaultValue={v.kind ?? "meetup"} className={inputCls}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls} htmlFor="status">Status</label>
        <select id="status" name="status" defaultValue={v.status === "draft" ? "draft" : "published"} className={inputCls}><option value="published">Published</option><option value="draft">Draft (hidden)</option></select></div>
      <div><label className={labelCls} htmlFor="starts_at">Starts (India time)</label><input id="starts_at" name="starts_at" type="datetime-local" required defaultValue={toLocalInput(v.starts_at)} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="ends_at">Ends</label><input id="ends_at" name="ends_at" type="datetime-local" defaultValue={toLocalInput(v.ends_at)} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls} htmlFor="venue">Venue (leave empty for an online event)</label><input id="venue" name="venue" maxLength={200} defaultValue={v.venue ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-2"><label className={labelCls} htmlFor="online_url">Online link (Zoom or any https link)</label><input id="online_url" name="online_url" type="url" placeholder="https://" defaultValue={v.online_url ?? ""} className={inputCls} />
        {!v.id && (meetOn.google || meetOn.teams) && (
          <p className="mt-1.5 text-[13px] text-cx-text-2">Or make one for you:{" "}
            <select name="meet" defaultValue="" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]"><option value="">No</option>{meetOn.google && <option value="google">Google Meet</option>}{meetOn.teams && <option value="teams">Microsoft Teams</option>}</select></p>
        )}</div>
      <div className="sm:col-span-2"><label className={labelCls} htmlFor="description">Details</label><textarea id="description" name="description" rows={4} maxLength={4000} defaultValue={v.description ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="capacity">Seats (empty = unlimited)</label><input id="capacity" name="capacity" type="number" min={1} defaultValue={v.capacity ?? ""} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="max_guests">Guests each person may bring</label><input id="max_guests" name="max_guests" type="number" min={0} max={10} defaultValue={v.max_guests ?? 0} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="reg_opens_at">Registration opens</label><input id="reg_opens_at" name="reg_opens_at" type="datetime-local" defaultValue={toLocalInput(v.reg_opens_at)} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="reg_closes_at">Registration closes</label><input id="reg_closes_at" name="reg_closes_at" type="datetime-local" defaultValue={toLocalInput(v.reg_closes_at)} className={inputCls} /></div>
      <div><label className={labelCls} htmlFor="visibility">Who can see it</label>
        <select id="visibility" name="visibility" defaultValue={v.visibility ?? "members"} className={inputCls}>{Object.entries(VIS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label className={labelCls} htmlFor="chapter_id">Group (needed for the group-only choice)</label>
        <select id="chapter_id" name="chapter_id" defaultValue={v.chapter_id ?? ""} className={inputCls}><option value="">None</option>{chapters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className={labelCls} htmlFor="batch_year">Reunion batch year</label><input id="batch_year" name="batch_year" type="number" min={1900} max={2100} defaultValue={v.batch_year ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 self-end text-[13.5px] text-cx-text-2"><input type="checkbox" name="waitlist" defaultChecked={v.waitlist ?? true} /> Keep a waiting list when full</label>
      <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Saving">{submit}</Submit></div>
    </ActionForm>
  );
}
