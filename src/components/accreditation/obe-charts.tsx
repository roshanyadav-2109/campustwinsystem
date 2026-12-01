"use client";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Legend } from "recharts";
import { PRIMARY, C } from "@/components/charts";

// CO / PO attainment against the target, on the 0-3 scale. One hue for attainment (the chart primary),
// grey for the target (the design system's comparison colour); no status colours, no second hue.
const TARGET = "#a1a1aa";
const axis = { stroke: "#BDBDBD", tick: { fill: "#242424", fontSize: 12, fontWeight: 600 }, tickLine: false };
export type Point = { code: string; attained: number | null; target: number };

export function AttainmentBars({ data, height = 240 }: { data: Point[]; height?: number }) {
  const rows = data.map((d) => ({ code: d.code, Attained: d.attained ?? 0, Target: d.target }));
  return (
    <div style={{ minWidth: rows.length > 10 ? rows.length * 44 : undefined }}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
          <CartesianGrid stroke={C.hair} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="code" {...axis} interval={0} />
          <YAxis domain={[0, 3]} ticks={[0, 1, 2, 3]} {...axis} width={36} />
          <Tooltip cursor={{ fill: PRIMARY, fillOpacity: 0.06 }} contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="Attained" fill={PRIMARY} radius={[3, 3, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Target" fill={TARGET} radius={[3, 3, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// the spider chart NBA reports like; needs at least 3 outcomes to read as a shape
export function AttainmentRadar({ data, height = 280 }: { data: Point[]; height?: number }) {
  if (data.length < 3) return <p className="text-[12.5px] text-ink-500">The spider chart needs at least three outcomes.</p>;
  const rows = data.map((d) => ({ code: d.code, Attained: d.attained ?? 0, Target: d.target }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RadarChart data={rows} outerRadius="72%">
        <PolarGrid stroke={C.hair} />
        <PolarAngleAxis dataKey="code" tick={{ fill: "#242424", fontSize: 12, fontWeight: 600 }} />
        <PolarRadiusAxis domain={[0, 3]} tickCount={4} angle={90} tick={{ fill: "#6B5B57", fontSize: 10 }} />
        <Tooltip contentStyle={{ fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Radar dataKey="Target" stroke={TARGET} fill={TARGET} fillOpacity={0.12} strokeDasharray="4 3" />
        <Radar dataKey="Attained" stroke={PRIMARY} fill={PRIMARY} fillOpacity={0.2} strokeWidth={2} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

export function AttainmentCharts({ data }: { data: Point[] }) {
  if (!data.some((d) => d.attained != null)) return <p className="text-[12.5px] text-ink-500">Nothing measured yet: tag tests, split them into questions, or mark a rubric.</p>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="overflow-x-auto"><AttainmentBars data={data} /></div>
      <AttainmentRadar data={data} />
    </div>
  );
}
