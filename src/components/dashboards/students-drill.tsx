"use client";
// Students by class, with zoom: click a class's bar and the chart zooms into that class's sections
// (owner, 4 Dec). "All classes" goes back. The Girls / Boys chips keep working in both views.
import { useState } from "react";
import { Columns, CAT, shade } from "@/ui/parts";

type Row = { id: number; name: string; level: number; girls: number; boys: number; other: number };
type Sec = Row & { classId: number };

export function StudentsDrill({ classes, sections }: { classes: Row[]; sections: Sec[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const other = classes.reduce((a, r) => a + r.other, 0);
  const series = [{ label: "Girls", color: CAT[2] }, { label: "Boys", color: shade(CAT[2], 2) }, ...(other ? [{ label: "Not given", color: shade(CAT[2], 3) }] : [])];
  const items = (list: Row[]) => list.map((r) => ({ key: String(r.id), label: r.name, value: r.girls + r.boys + r.other,
    parts: other ? [r.girls, r.boys, r.other] : [r.girls, r.boys], group: r.level <= 5 ? "p" : r.level <= 8 ? "m" : "s" }));
  const cls = classes.find((c) => c.id === open);
  const secs = sections.filter((s) => s.classId === open);
  const stages = classes.some((r) => r.level > 0) ? [{ key: "p", label: "Primary" }, { key: "m", label: "Middle" }, { key: "s", label: "Secondary" }] : undefined;

  return cls ? (
    <div key={`c${cls.id}`} className="ct-zoom-in">
      <div className="mb-3 flex items-center gap-3">
        <button type="button" className="ct-btn ct-btn-xs" onClick={() => setOpen(null)}>‹ Full view</button>
        <span className="text-[14px] font-semibold">Class {cls.name}</span>
      </div>
      <Columns label={`Class ${cls.name} by section`} height={150} series={series} values empty="No sections" items={items(secs.map((s) => ({ ...s, name: `${cls.name}-${s.name}` })))} />
    </div>
  ) : (
    <div key="all" className="ct-zoom-out">
      <Columns label="Students by class" height={150} series={series} values groups={stages} empty="No students yet" items={items(classes)}
        onBar={sections.length ? (k) => setOpen(Number(k)) : undefined} />
    </div>
  );
}
