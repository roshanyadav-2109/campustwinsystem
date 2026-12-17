import { Bars } from "@/components/bars";

// One hue (owner rule). Bars for "count by"; a simple line for months or dates.
export function Chart({ kind, rows }: { kind: string; rows: { key: string; value: number }[] }) {
  if (!rows.length || kind === "table") return null;
  if (kind === "bar") return <Bars rows={rows.slice(0, 20).map((r) => ({ label: r.key, value: Number(r.value) }))} />;
  const max = Math.max(1, ...rows.map((r) => Number(r.value)));
  const w = 640, h = 180, step = rows.length > 1 ? w / (rows.length - 1) : w;
  const pts = rows.map((r, i) => `${Math.round(i * step)},${Math.round(h - (Number(r.value) / max) * (h - 10))}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-48 w-full" role="img" aria-label="Line chart">
        <polyline points={pts} fill="none" stroke="#2563eb" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex justify-between text-[11.5px] text-cx-muted"><span>{rows[0].key}</span><span>{rows[rows.length - 1].key}</span></div>
    </div>
  );
}
