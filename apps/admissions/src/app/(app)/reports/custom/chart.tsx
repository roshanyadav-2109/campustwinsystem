import { Bars } from "@/components/bars";
import { LineChart } from "@/components/dash/charts";

// One hue (owner rule). Bars for "count by"; a line for months or dates.
export function Chart({ kind, rows }: { kind: string; rows: { key: string; value: number }[] }) {
  if (!rows.length || kind === "table") return null;
  if (kind === "bar") return <Bars rows={rows.slice(0, 20).map((r) => ({ label: r.key, value: Number(r.value) }))} />;
  return <div className="max-w-[760px]"><LineChart labels={rows.map((r) => String(r.key))} series={[{ name: "Total", colour: "#2784ee", values: rows.map((r) => Number(r.value)) }]} /></div>;
}
