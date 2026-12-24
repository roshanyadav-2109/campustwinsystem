import { Figures } from "@/components/lead/figures";
import { Records } from "@/components/student/record-list";
import { Empty } from "@/ui/parts";
import type { PromSummaryRow } from "@/lib/data/promotion";

/** Outcomes by class, to read (the principal sees every class, a class teacher their own). */
export function PromotionSummary({ rows, title }: { rows: PromSummaryRow[]; title?: string }) {
  if (!rows.length) return title ? null : <Empty icon="classes" title="No outcomes yet" line="They show here once the office moves a class." />;
  const sum = (k: "promoted" | "retained" | "transferred" | "graduated") => rows.reduce((n, r) => n + r[k], 0);
  return (
    <section className={title ? "mt-9" : ""}>
      {title && <h2 className="ct-h2 mb-3">{title}</h2>}
      <Figures items={[{ title: "Promoted", value: sum("promoted") }, { title: "Kept back", value: sum("retained") }, { title: "Left", value: sum("transferred") }, { title: "Passed out", value: sum("graduated") }]} />
      <Records label="Outcomes by class" columns={[{ label: "Class" }, { label: "Promoted", align: "right", width: "15%" }, { label: "Kept back", align: "right", width: "15%" }, { label: "Left", align: "right", width: "13%" }, { label: "Passed out", align: "right", width: "15%" }, { label: "Total", align: "right", width: "13%" }]}
        rows={rows.map((r) => ({ id: r.classId, name: r.className, cells: [`Class ${r.className}`, r.promoted || "", r.retained || "", r.transferred || "", r.graduated || "", r.total] }))} />
    </section>
  );
}
