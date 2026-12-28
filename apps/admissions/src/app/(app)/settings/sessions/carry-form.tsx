"use client";
import { useEffect, useState } from "react";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { Icon } from "@/components/icons";
import { carryForward, countCarry, type CarryPick } from "./actions";

const LEAVE: [string, string][] = [["joined_elsewhere", "Joined another college"], ["not_interested", "Not interested"], ["not_eligible", "Not eligible"], ["fees", "Fees too high"], ["distance", "Too far"], ["not_reachable", "Could not be reached"], ["applied", "Applied but not admitted"]];
type S = { id: number; name: string; locked: boolean };

// People of an earlier session go into the new one as new enquiries; the earlier session stays as it was.
export function CarryForm({ sessions, from, to, programmes }: { sessions: S[]; from: number; to: number; programmes: { id: number; name: string }[] }) {
  const [p, setP] = useState<CarryPick>({ from, to, leave: ["joined_elsewhere", "not_interested", "not_eligible"], programme_id: "", temperature: "", keep_owner: true });
  const [n, setN] = useState<{ go?: number; all?: number; admitted?: number; error?: string }>({}), [done, setDone] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const same = p.from === p.to, key = JSON.stringify(p);
  useEffect(() => { let on = true; const q = JSON.parse(key) as CarryPick; if (q.from !== q.to) countCarry(q).then((r) => { if (on) setN(r); }); return () => { on = false; }; }, [key]);
  const set = (x: Partial<CarryPick>) => { setDone(null); setN({}); setP({ ...p, ...x }); };
  async function run() {
    setBusy(true); let total = 0;
    for (let i = 0; i < 80; i++) {
      const r = await carryForward(p);
      if (r.error) { setN({ ...n, error: r.error }); break; }
      total += r.done ?? 0; setDone(total);
      if (!r.left || !r.done) { setN(await countCarry(p)); window.dispatchEvent(new CustomEvent("eternity:toast", { detail: `${total.toLocaleString("en-IN")} ${total === 1 ? "person" : "people"} carried forward.` })); break; }
    }
    setBusy(false);
  }
  const pick = (id: string, label: string, value: string | number, on: (v: string) => void, options: [string | number, string][]) => (
    <div><label htmlFor={id} className={labelCls}>{label}</label><select id={id} value={value} disabled={busy} onChange={(e) => on(e.target.value)} className={inputCls}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
  );
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
        {pick("cf-from", "From", p.from, (v) => set({ from: Number(v) }), sessions.map((s) => [s.id, s.name]))}
        <span className="flex h-9 items-center text-cx-blue"><Icon name="arrow-right" size={18} /></span>
        {pick("cf-to", "To", p.to, (v) => set({ to: Number(v) }), sessions.filter((s) => !s.locked).map((s) => [s.id, s.name]))}
      </div>
      <fieldset>
        <legend className={labelCls}>Leave out</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="edge flex h-11 items-center gap-2.5 rounded-md bg-cx-raised px-3 text-[13.5px]"><input type="checkbox" checked disabled className="h-4 w-4 accent-[#2b4fd8]" />Admitted here</label>
          {LEAVE.map(([k, t]) => <label key={k} className="edge flex h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 text-[13.5px] hover:bg-cx-hover"><input type="checkbox" disabled={busy} checked={p.leave.includes(k)} onChange={(e) => set({ leave: e.target.checked ? [...p.leave, k] : p.leave.filter((x) => x !== k) })} className="h-4 w-4 accent-[#2b4fd8]" />{t}</label>)}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        {pick("cf-prog", "Programme", p.programme_id, (v) => set({ programme_id: v }), [["", "All programmes"], ...programmes.map((x): [number, string] => [x.id, x.name])])}
        {pick("cf-temp", "Interest", p.temperature, (v) => set({ temperature: v }), [["", "Everyone"], ["hot", "Hot"], ["warm", "Warm"], ["cold", "Cold"]])}
      </div>
      <label className="flex items-center gap-2.5 text-[13.5px]"><input type="checkbox" disabled={busy} checked={p.keep_owner} onChange={(e) => set({ keep_owner: e.target.checked })} className="h-4 w-4 accent-[#2b4fd8]" />Keep the same counsellor</label>
      <div aria-live="polite" className="rounded-lg bg-[#f2f5ff] p-5 text-center">
        {same ? <p className="text-[13.5px]">Choose two different sessions</p> : n.error ? <p className="text-[13.5px] text-cx-bad">{n.error}</p> : done === null && n.go === undefined ? <p className="flex h-[60px] items-center justify-center" aria-label="Counting"><span className="dots3"><i /><i /><i /></span></p> : <>
          <p className="text-[34px] font-semibold leading-10 tracking-[-0.02em] tabular-nums">{(done ?? n.go ?? 0).toLocaleString("en-IN")}</p>
          <p className="text-[13px] text-cx-text-2">{done !== null ? "carried forward" : `of ${(n.all ?? 0).toLocaleString("en-IN")} people will go`}</p>
        </>}
      </div>
      <button type="button" onClick={run} disabled={busy || same || !n.go} className={`${btnPrimary} w-full`}>{busy ? "Carrying" : "Carry forward"}</button>
    </div>
  );
}
