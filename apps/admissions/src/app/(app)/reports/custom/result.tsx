import { Section, Table, td, Empty } from "@/components/ui";
import { Chart } from "./chart";
import type { Result } from "./spec";

const show = (v: unknown, type: string) => (v == null ? "" : type === "n" ? Number(v).toLocaleString("en-IN") : String(v));

export function ReportResult({ r, chart, csv }: { r: Result; chart: string; csv: string }) {
  return (
    <div className="space-y-4">
      {r.grouped && chart !== "table" && r.rows.length > 0 && <Section><Chart kind={chart} rows={r.rows as { key: string; value: number }[]} /></Section>}
      <Section title={`${r.rows.length.toLocaleString("en-IN")} row${r.rows.length === 1 ? "" : "s"}`} right={<a href={csv} className="text-[13px] font-medium text-cx-link hover:underline">Download CSV</a>} flush>
        {r.rows.length ? (
          <Table head={r.columns.map((c) => ({ label: c.label, right: c.type === "n" }))}>
            {r.rows.map((row, i) => (
              <tr key={i}>{r.columns.map((c) => <td key={c.key} className={`${td} ${c.type === "n" ? "text-right tabular-nums" : ""}`}>{show(row[c.key], c.type)}</td>)}</tr>
            ))}
          </Table>
        ) : <Empty>Nothing matches.</Empty>}
      </Section>
    </div>
  );
}
