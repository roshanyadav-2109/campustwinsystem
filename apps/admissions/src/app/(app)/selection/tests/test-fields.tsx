import { inputCls, labelCls } from "@/components/ui";

export type OnlineTest = {
  id: number; name: string; instructions: string | null; duration_min: number; sections: { name: string; pool: string; count: number }[]; shuffle: boolean; late_join_min: number;
  max_tab_switches: number | null; show_score: boolean; reschedule_hours: number; max_moves: number; status: string;
};
export const TEST_STATUS: Record<string, string> = { draft: "Being made", ready: "Ready", closed: "Closed" };
const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

export function TestFields({ t, pools }: { t?: OnlineTest; pools: string[] }) {
  const secs = [...(t?.sections ?? []), ...Array.from({ length: Math.max(2, 5 - (t?.sections.length ?? 0)) }, () => ({ name: "", pool: "", count: 0 }))].slice(0, 8);
  return (
    <div className="space-y-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label className={labelCls}>Name<Req /></label><input name="name" required defaultValue={t?.name ?? ""} maxLength={120} className={inputCls} /></div>
        <div><label className={labelCls}>Minutes allowed<Req /></label><input name="duration_min" type="number" min={5} max={600} defaultValue={t?.duration_min ?? 60} className={inputCls} /></div>
      </div>
      <div><label className={labelCls}>Instructions for applicants</label><textarea name="instructions" rows={3} maxLength={4000} defaultValue={t?.instructions ?? ""} className={inputCls} /></div>
      <div>
        <p className={labelCls}>Sections: each picks this many questions at random from a pool</p>
        <datalist id="pools">{pools.map((p) => <option key={p} value={p} />)}</datalist>
        <div className="space-y-2">
          {secs.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_100px] gap-2">
              <input name="sec_name" placeholder="Section name" defaultValue={s.name} className={inputCls} aria-label="Section name" />
              <input name="sec_pool" list="pools" placeholder="Question pool" defaultValue={s.pool} className={inputCls} aria-label="Question pool" />
              <input name="sec_count" type="number" min={0} max={200} placeholder="How many" defaultValue={s.count || ""} className={inputCls} aria-label="How many questions" />
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className={labelCls}>Can start up to (minutes late)</label><input name="late_join_min" type="number" min={0} max={240} defaultValue={t?.late_join_min ?? 15} className={inputCls} /></div>
        <div><label className={labelCls}>End the test after this many tab switches</label><input name="max_tab_switches" type="number" min={1} max={100} defaultValue={t?.max_tab_switches ?? ""} placeholder="Never" className={inputCls} /></div>
        <div><label className={labelCls}>Status</label>
          <select name="status" defaultValue={t?.status ?? "draft"} className={inputCls}>{Object.entries(TEST_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className={labelCls}>Applicants can move their slot up to (hours before)</label><input name="reschedule_hours" type="number" min={0} max={720} defaultValue={t?.reschedule_hours ?? 24} className={inputCls} /></div>
        <div><label className={labelCls}>How many times they can move it</label><input name="max_moves" type="number" min={0} max={10} defaultValue={t?.max_moves ?? 1} className={inputCls} /></div>
      </div>
      <div className="flex flex-wrap gap-5 text-[13.5px] text-cx-text">
        <label className="flex items-center gap-2"><input type="checkbox" name="shuffle" defaultChecked={t ? t.shuffle : true} className="h-4 w-4 accent-cx-text" /> Different order of questions and options for each applicant</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="show_score" defaultChecked={t?.show_score ?? false} className="h-4 w-4 accent-cx-text" /> Show the score to the applicant at the end</label>
      </div>
    </div>
  );
}
