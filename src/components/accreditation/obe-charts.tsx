"use client";
// How far each outcome was reached, on the 0 to 3 scale, with its target in the tip.
import { Columns } from "@/ui/parts";
import { lv } from "./obe-ui";

export type Point = { code: string; attained: number | null; target: number };
export function AttainmentCharts({ data }: { data: Point[] }) {
  const shown = data.filter((d) => d.attained != null);
  if (shown.length < 2) return null;
  return (
    <section className="mb-6 rounded-[8px] bg-panel p-5">
      <h2 className="mb-3 text-[16px] font-semibold">Attainment, 0 to 3</h2>
      <Columns label="Attainment" height={150} values format={(n) => lv(n) || "0"} items={shown.map((d) => ({ key: d.code, label: d.code, value: Number(d.attained), tip: `${d.code} ${lv(d.attained)}, target ${lv(d.target)}` }))} />
    </section>
  );
}
