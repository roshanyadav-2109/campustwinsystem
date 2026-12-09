import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveWindow } from "./actions";

export type BookingWindow = {
  id: number; name: string; status: string; opens_at: string; closes_at: string; check_in: string | null; max_choices: number; roommates: boolean;
  allot_by: string; booking_fee: number; pay_first: boolean; rule_years: number[]; rule_genders: string[]; rule_programmes: number[]; note: string | null;
  options: number; applied: number; waiting: number; offered: number; confirmed: number; checked_in: number; manage: boolean;
};
export const WINDOW_STATUS: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed to new", done: "Finished" };
export const APP_STATUS: Record<string, string> = {
  submitted: "Applied", waitlisted: "Waiting list", allotted: "Room offered", confirmed: "Allotted", checked_in: "Checked in", rejected: "Rejected", withdrawn: "Withdrawn",
};
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
// an ISO time shown in India time for a datetime-local field
export const localIST = (iso: string | null | undefined) =>
  iso ? new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16) : "";

export function WindowForm({ w, programmes }: { w?: BookingWindow | null; programmes: { id: number; name: string }[] }) {
  return (
    <ActionForm action={saveWindow} className="space-y-2.5">
      {w && <input type="hidden" name="id" value={w.id} />}
      <div><label className={labelCls} htmlFor="bw-n">Name<Req /></label><input id="bw-n" name="name" required minLength={2} maxLength={80} defaultValue={w?.name ?? ""} placeholder="Hostel booking 2027-28" className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={labelCls} htmlFor="bw-o">Opens<Req /></label><input id="bw-o" name="opens" type="datetime-local" required defaultValue={localIST(w?.opens_at)} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="bw-c">Closes<Req /></label><input id="bw-c" name="closes" type="datetime-local" required defaultValue={localIST(w?.closes_at)} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="bw-i">Check-in day</label><input id="bw-i" name="check_in" type="date" defaultValue={w?.check_in ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="bw-m">Choices<Req /></label><select id="bw-m" name="max_choices" required defaultValue={w?.max_choices ?? 3} className={inputCls}><option value={1}>1</option><option value={2}>2</option><option value={3}>3</option></select></div>
        <div><label className={labelCls} htmlFor="bw-a">Rooms given by<Req /></label><select id="bw-a" name="allot_by" required defaultValue={w?.allot_by ?? "first_come"} className={inputCls}><option value="first_come">First come</option><option value="merit">Merit (scores you enter)</option></select></div>
        <div><label className={labelCls} htmlFor="bw-f">Booking fee (Rs)</label><input id="bw-f" name="booking_fee" type="number" min={0} defaultValue={w?.booking_fee ?? 0} className={inputCls} /></div>
      </div>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="pay_first" defaultChecked={!!w?.pay_first} />Booking fee must be paid before a room is given</label>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="roommates" defaultChecked={w ? w.roommates : true} />Students may ask for a roommate</label>
      <fieldset><legend className={labelCls}>Open to (leave empty for everyone)</legend>
        <div className="flex flex-wrap gap-3 text-[13px]">{[["male", "Male"], ["female", "Female"], ["other", "Other"]].map(([k, l]) => (
          <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="genders" value={k} defaultChecked={w?.rule_genders.includes(k)} />{l}</label>))}</div>
      </fieldset>
      <div><label className={labelCls} htmlFor="bw-y">Years (for example 1, 2)</label><input id="bw-y" name="years" defaultValue={w?.rule_years.join(", ") ?? ""} className={inputCls} /></div>
      {programmes.length > 0 && <div><label className={labelCls} htmlFor="bw-p">Programmes</label>
        <select id="bw-p" name="programmes" multiple size={Math.min(5, programmes.length)} defaultValue={(w?.rule_programmes ?? []).map(String)} className={inputCls}>
          {programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
      <div><label className={labelCls} htmlFor="bw-t">Note for students</label><textarea id="bw-t" name="note" rows={2} maxLength={500} defaultValue={w?.note ?? ""} className={inputCls} /></div>
      <Submit className={`${btnPrimary} w-full`} pending="Saving">{w ? "Save changes" : "Make booking"}</Submit>
    </ActionForm>
  );
}
