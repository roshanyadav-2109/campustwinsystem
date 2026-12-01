import { TEST_KIND, type Audience } from "@/lib/tests";
import { istValue } from "@/lib/drive";
import { inputCls, labelCls, btnPrimary } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveTest } from "./actions";

export type Test = { id: number; title: string; kind: string; description: string | null; training_id: number | null; duration_min: number; negative_marking: number;
  pass_mark: number | null; opens_at: string | null; closes_at: string | null; max_attempts: number; shuffle: boolean; leaderboard: boolean;
  show_key_after_close: boolean; audience: Audience; status: string };

export function TestForm({ t, trainings, locked }: { t?: Test; trainings: { id: number; name: string }[]; locked?: boolean }) {
  const a = t?.audience ?? {};
  return (
    <ActionForm action={saveTest} reset={!t} className="grid gap-3 md:grid-cols-3">
      {t && <input type="hidden" name="id" value={t.id} />}
      {locked && <p className="text-[13px] text-cx-muted md:col-span-3">Students have started this test: only the window, description, leaderboard and answer-key settings can change.</p>}
      <div className="md:col-span-2"><label htmlFor="xt" className={labelCls}>Title</label><input id="xt" name="title" required maxLength={120} defaultValue={t?.title} className={inputCls} /></div>
      <div><label htmlFor="xk" className={labelCls}>Kind</label><select id="xk" name="kind" defaultValue={t?.kind ?? "aptitude"} className={inputCls}>{Object.entries(TEST_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div><label htmlFor="xd" className={labelCls}>Minutes</label><input id="xd" name="duration_min" type="number" min={1} max={300} defaultValue={t?.duration_min ?? 30} className={inputCls} /></div>
      <div><label htmlFor="xn" className={labelCls}>Negative marking (share of the marks, 0 to 1)</label><input id="xn" name="negative_marking" type="number" step="0.05" min={0} max={1} defaultValue={t?.negative_marking ?? 0} className={inputCls} /></div>
      <div><label htmlFor="xp" className={labelCls}>Pass mark (optional)</label><input id="xp" name="pass_mark" type="number" step="0.5" min={0} defaultValue={t?.pass_mark ?? ""} className={inputCls} /></div>
      <div><label htmlFor="xo" className={labelCls}>Opens (India time, optional)</label><input id="xo" name="opens_at" type="datetime-local" defaultValue={istValue(t?.opens_at)} className={inputCls} /></div>
      <div><label htmlFor="xc" className={labelCls}>Closes (optional)</label><input id="xc" name="closes_at" type="datetime-local" defaultValue={istValue(t?.closes_at)} className={inputCls} /></div>
      <div><label htmlFor="xa" className={labelCls}>Attempts allowed</label><input id="xa" name="max_attempts" type="number" min={1} max={10} defaultValue={t?.max_attempts ?? 1} className={inputCls} /></div>
      <div><label htmlFor="xr" className={labelCls}>Part of a training (optional)</label><select id="xr" name="training_id" defaultValue={t?.training_id ?? ""} className={inputCls}><option value="">None</option>{trainings.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div><label htmlFor="a1" className={labelCls}>Programmes (blank = all)</label><input id="a1" name="programmes" defaultValue={a?.programmes?.join(", ") ?? ""} className={inputCls} /></div>
      <div><label htmlFor="a2" className={labelCls}>Batches</label><input id="a2" name="batch_years" placeholder="2026, 2027" defaultValue={a?.batch_years?.join(", ") ?? ""} className={inputCls} /></div>
      <input type="hidden" name="campuses" value={a?.campuses?.join(", ") ?? ""} /><input type="hidden" name="branches" value={a?.branches?.join(", ") ?? ""} />
      <div className="md:col-span-3"><label htmlFor="xe" className={labelCls}>Instructions</label><textarea id="xe" name="description" rows={2} maxLength={2000} defaultValue={t?.description ?? ""} className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="shuffle" value="1" defaultChecked={t?.shuffle ?? true} />Shuffle questions and options</label>
      <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="leaderboard" value="1" defaultChecked={t?.leaderboard ?? false} />Leaderboard (students choose to appear)</label>
      <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" name="show_key" value="1" defaultChecked={t?.show_key_after_close ?? true} />Show answers after the test closes</label>
      <div><Submit className={btnPrimary}>{t ? "Save" : "Add test"}</Submit></div>
    </ActionForm>
  );
}
