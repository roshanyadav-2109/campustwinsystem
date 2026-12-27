"use client";
// Present share over time with its own ticks under it: tick Away and the graph and its figures show who was not there.
// Every percentage is worked out from the day's counts.
import { useState } from "react";
import { AreaTrend, fmtNum, fmtPct } from "@/ui/parts";
import { BlockTicks } from "@/ui/block-ticks";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";

export type ShareDay = { key: string; label: string; /** the words before the figure on hover */ tip: string; ok: number; n: number };

const share = (part: number, of: number) => (of ? Math.round((part / of) * 1000) / 10 : 0);

export function ShareTrend({ days, label, height, limit, min, unit, latest, whole, className }: {
  days: ShareDay[]; label: string; height: number;
  /** the minimum, drawn across the present share only */ limit?: number;
  /** the bottom of the axis for the present share */ min?: number;
  unit?: string;
  /** the latest day and the average stand above the graph */ latest?: boolean;
  /** one figure above the graph: the whole period */ whole?: { title: string; value: string; ok: number; n: number };
  /** around the graph */ className?: string;
}) {
  const [ticks, setTicks] = useState<string[]>([]);
  const away = ticks.length === 1 && ticks[0] === "away";
  const count = (d: { ok: number; n: number }) => (away ? d.n - d.ok : d.ok);
  const last = days[days.length - 1];
  // half to full is the scale unless told otherwise, so a day that moves by one or two in a hundred stays a small move (owner, 27 Dec 2026)
  const floor = min ?? (days.some((d) => share(d.ok, d.n) < 50) ? 0 : 50);
  const sum = days.reduce((a, d) => ({ ok: a.ok + d.ok, n: a.n + d.n }), { ok: 0, n: 0 });
  return (
    <>
      {latest && last && <FigBlocks><FigBlock label={`Latest, ${last.label}`} value={fmtPct(share(count(last), last.n))} /><FigBlock label={away ? "Average away" : "Average"} value={fmtPct(share(count(sum), sum.n))} /></FigBlocks>}
      {whole && <FigBlocks><FigBlock label={away ? `${whole.title}, away` : whole.title} value={away ? fmtPct(share(count(whole), whole.n)) : whole.value} /></FigBlocks>}
      {(!whole || days.length > 1) && (
        <div className={className}>
          <AreaTrend label={away ? "Away each time" : label} format={(n) => `${Math.round(n)}%`} cap={100} height={height} empty="No attendance yet"
            limit={away ? undefined : limit} min={away ? 0 : floor} max={away && min == null ? undefined : 100}
            points={days.map((d) => ({ label: d.label, value: share(count(d), d.n), tip: `${d.tip} ${fmtPct(share(count(d), d.n))} (${fmtNum(count(d))}/${fmtNum(d.n)}${unit ? ` ${unit}` : ""})` }))} />
        </div>
      )}
      {days.length > 0 && <BlockTicks label="Attendance" options={[{ key: "present", label: "Present" }, { key: "away", label: "Away" }]} value={ticks} onChange={setTicks} />}
    </>
  );
}
