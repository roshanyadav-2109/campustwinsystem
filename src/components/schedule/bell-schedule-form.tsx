"use client";
// The institution's bell times: the name, start and end of each period, the same for every class. No lessons go in a break.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Period } from "@/components/schedule/shared";
import { saveBellSchedule, type PeriodInput } from "@/app/dashboard/schedule/actions";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, IconBtn, Input, Note } from "@/ui/parts";
import { ConfirmDialog } from "@/ui/kit";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";

export function BellScheduleForm({ periods }: { periods: Period[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<PeriodInput[]>(() =>
    periods.map((p) => ({ periodNo: p.period_no, label: p.label, start: p.start_time, end: p.end_time, isBreak: p.is_break })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const change = (next: PeriodInput[]) => { setMsg(null); setDirty(true); setRows(next); };
  const set = (i: number, patch: Partial<PeriodInput>) => change(rows.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  const add = () => {
    const next = Math.max(0, ...rows.map((x) => x.periodNo)) + 1, last = rows[rows.length - 1];
    change([...rows, { periodNo: next, label: `Period ${rows.filter((x) => !x.isBreak).length + 1}`, start: last?.end ?? "08:00", end: "", isBreak: false }]);
  };
  const removed = periods.filter((p) => !rows.some((r) => r.periodNo === p.period_no));
  const save = () => {
    setMsg(null);
    start(async () => {
      const res = await saveBellSchedule(rows);
      setAsking(false);
      if (res.ok) { setDirty(false); setMsg({ ok: true, text: "Bell times saved" }); router.refresh(); }
      else setMsg({ ok: false, text: res.error });
    });
  };
  return (
    <form className="max-w-[860px]" onSubmit={(e) => { e.preventDefault(); if (removed.length) setAsking(true); else save(); }}>
      <UnsavedGuard dirty={dirty && !pending} what="bell times" />
      {rows.length > 0 && (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Name</th><th className="w-[150px]">Starts</th><th className="w-[150px]">Ends</th><th className="w-[90px] text-center">Break</th><th className="w-[60px]"><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.periodNo}>
              <th scope="row"><Input aria-label="Name" required value={r.label} maxLength={40} placeholder="Period 1 or Lunch" onChange={(e) => set(i, { label: e.target.value })} /></th>
              <td><Input aria-label={`${r.label} starts at`} required type="time" value={r.start} onChange={(e) => set(i, { start: e.target.value })} /></td>
              <td><Input aria-label={`${r.label} ends at`} required type="time" value={r.end} onChange={(e) => set(i, { end: e.target.value })} /></td>
              <td className="text-center"><input type="checkbox" aria-label={`${r.label} is a break`} checked={r.isBreak} onChange={(e) => set(i, { isBreak: e.target.checked })} /></td>
              <td className="text-center"><IconBtn icon="trash" label={`Remove ${r.label}`} disabled={rows.length <= 1} onClick={() => change(rows.filter((_, j) => j !== i))} /></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Btn type="submit" kind="primary" disabled={pending || !rows.length}>{pending ? "Saving…" : "Save"}</Btn>
        <Btn icon="new" disabled={rows.length >= 20} onClick={add}>Add a period</Btn>
        {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      </div>
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} onConfirm={save} busy={pending} title={`Remove ${removed.map((p) => p.label).join(", ")}?`} confirm="Remove and save">
        Its lessons are cleared from every class&apos;s timetable.
      </ConfirmDialog>
    </form>
  );
}
