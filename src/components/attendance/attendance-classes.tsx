"use client";
// The classes' graph and the sections under it share one pair of ticks: below the minimum, or at it and above.
import { useState } from "react";
import { BarList, Card } from "@/ui/parts";
import { BlockTicks } from "@/ui/block-ticks";
import { Records, type RecordColumn, type RecordFilter, type RecordRow } from "@/components/student/record-list";
import s from "@/components/dashboards/student/home.module.css";

export function AttendanceClasses({ need, trend, classes, barLabel, listLabel, columns, filters, rows }: {
  need: number; /** the card beside the classes */ trend: React.ReactNode;
  classes: { key: string; label: string; value: number }[]; barLabel: string; listLabel: string;
  columns: RecordColumn[]; filters: RecordFilter[]; rows: RecordRow[];
}) {
  const [ticks, setTicks] = useState<string[]>([]);
  const state = (v: number) => (v < need ? "low" : "fine");
  const both = classes.some((c) => c.value < need) && classes.some((c) => c.value >= need);
  const bars = ticks.length ? classes.filter((c) => ticks.includes(state(c.value))) : classes;
  const list = ticks.length ? rows.filter((r) => ticks.includes(r.tags?.state ?? "")) : rows;
  return (
    <>
      {(!!trend || classes.length > 0) && (
        <div className={s.home}>
          <div className={`${s.grid} mb-4`}>
            {!!trend && <Card title="Last 30 days" className={`${s.tile} ${classes.length ? s.c7 : ""}`}>{trend}</Card>}
            {classes.length > 0 && (
              <Card title="By class" className={`${s.tile} ${trend ? s.c5 : ""}`}>
                <BarList label={barLabel} max={100} format={(n) => `${Math.round(n * 10) / 10}%`} items={bars} />
                {both && <BlockTicks label="Classes shown" options={[{ key: "low", label: `Below ${need}%` }, { key: "fine", label: `${need}% and above` }]} value={ticks} onChange={setTicks} />}
              </Card>
            )}
          </div>
        </div>
      )}
      <Records art="no-students" label={listLabel} size={60} none="No sections yet" columns={columns} filters={filters} rows={list} />
    </>
  );
}
