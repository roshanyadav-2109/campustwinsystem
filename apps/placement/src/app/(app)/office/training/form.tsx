import { TRAINING_KIND, TRAINING_MODE, TRAINING_STATUS, type Audience } from "@/lib/tests";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTraining } from "./actions";

export type Training = { id: number; name: string; kind: string; company_id: number | null; trainer: string | null; description: string | null; mode: string;
  venue_or_link: string | null; starts_on: string | null; ends_on: string | null; schedule: string | null; capacity: number | null; audience: Audience;
  min_attendance_pct: number; certificate: boolean; self_enrol: boolean; status: string };

export function TrainingForm({ t, companies }: { t?: Training; companies: { id: number; name: string }[] }) {
  const a = t?.audience ?? {};
  return (
    <ActionForm action={saveTraining} reset={!t} className="grid gap-3 md:grid-cols-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="md:col-span-2"><label htmlFor="tn" className={labelCls}>Name</label><input id="tn" name="name" required maxLength={120} defaultValue={t?.name} className={inputCls} /></div>
      <div><label htmlFor="tk" className={labelCls}>Kind</label><select id="tk" name="kind" defaultValue={t?.kind ?? "aptitude"} className={inputCls}>{Object.entries(TRAINING_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label htmlFor="tc" className={labelCls}>For a company (optional)</label><select id="tc" name="company_id" defaultValue={t?.company_id ?? ""} className={inputCls}><option value="">None</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label htmlFor="tt" className={labelCls}>Trainer</label><input id="tt" name="trainer" maxLength={120} defaultValue={t?.trainer ?? ""} className={inputCls} /></div>
      <div><label htmlFor="tm" className={labelCls}>Mode</label><select id="tm" name="mode" defaultValue={t?.mode ?? "in_person"} className={inputCls}>{Object.entries(TRAINING_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="md:col-span-2"><label htmlFor="tv" className={labelCls}>Venue or online link</label><input id="tv" name="venue_or_link" maxLength={300} defaultValue={t?.venue_or_link ?? ""} className={inputCls} /></div>
      <div><label htmlFor="ts" className={labelCls}>Status</label><select id="ts" name="status" defaultValue={t?.status ?? "planned"} className={inputCls}>{Object.entries(TRAINING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label htmlFor="t1" className={labelCls}>Starts</label><input id="t1" name="starts_on" type="date" defaultValue={t?.starts_on ?? ""} className={inputCls} /></div>
      <div><label htmlFor="t2" className={labelCls}>Ends</label><input id="t2" name="ends_on" type="date" defaultValue={t?.ends_on ?? ""} className={inputCls} /></div>
      <div><label htmlFor="t3" className={labelCls}>Seats (blank = no limit)</label><input id="t3" name="capacity" type="number" min={1} defaultValue={t?.capacity ?? ""} className={inputCls} /></div>
      <div className="md:col-span-2"><label htmlFor="t4" className={labelCls}>Schedule (as text)</label><input id="t4" name="schedule" maxLength={300} placeholder="Mon, Wed 4 to 6 pm" defaultValue={t?.schedule ?? ""} className={inputCls} /></div>
      <div><label htmlFor="t5" className={labelCls}>Attendance needed for completion (%)</label><input id="t5" name="min_attendance_pct" type="number" min={0} max={100} defaultValue={t?.min_attendance_pct ?? 75} className={inputCls} /></div>
      <div><label htmlFor="a1" className={labelCls}>Programmes (blank = all)</label><input id="a1" name="programmes" defaultValue={a?.programmes?.join(", ") ?? ""} className={inputCls} /></div>
      <div><label htmlFor="a2" className={labelCls}>Batches</label><input id="a2" name="batch_years" placeholder="2026, 2027" defaultValue={a?.batch_years?.join(", ") ?? ""} className={inputCls} /></div>
      <div><label htmlFor="a3" className={labelCls}>Campuses</label><input id="a3" name="campuses" defaultValue={a?.campuses?.join(", ") ?? ""} className={inputCls} /></div>
      <input type="hidden" name="branches" value={a?.branches?.join(", ") ?? ""} />
      <div className="md:col-span-3"><label htmlFor="td" className={labelCls}>Description</label><textarea id="td" name="description" rows={3} maxLength={4000} defaultValue={t?.description ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="self_enrol" value="1" defaultChecked={t?.self_enrol ?? true} />Students may enrol themselves</label>
      <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="certificate" value="1" defaultChecked={t?.certificate ?? true} />Certificate on completion</label>
      <div><Submit className={btnPrimary}>{t ? "Save" : "Add training"}</Submit></div>
    </ActionForm>
  );
}
