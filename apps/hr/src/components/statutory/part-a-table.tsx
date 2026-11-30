// Form 130 Part A: tax deducted and deposited, quarter by quarter, with the challan details (BSR code, serial, date) read from
// the organisation's challan records (hr.form130_part_a). Server-safe; the existing Form 130 page can drop this in place of
// its "deposit details" column.
type Deposit = { bsr_code: string; serial_no: string; paid_on: string; amount: number; minor_head: string | null; months: string[] };
type Quarter = { quarter: number; tax_deducted: number; tax_on_challans: number; deposits: Deposit[] };
export type PartA = { fy_start: string; quarters: Quarter[] };

const rs = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const cell = "border border-gray-300 p-1.5 align-top";

export function PartATable({ data }: { data: PartA }) {
  const tot = data.quarters.reduce((s, q) => s + Number(q.tax_deducted), 0);
  const dep = data.quarters.reduce((s, q) => s + Number(q.tax_on_challans), 0);
  return (
    <>
      <table className="w-full border border-gray-400 text-left">
        <thead>
          <tr><th className={cell}>Quarter</th><th className={cell + " text-right"}>Tax deducted</th><th className={cell + " text-right"}>Tax deposited</th><th className={cell}>BSR code of the bank branch</th><th className={cell}>Date of deposit</th><th className={cell}>Challan serial number</th><th className={cell + " text-right"}>Amount</th></tr>
        </thead>
        <tbody>
          {data.quarters.map((q) => {
            const rows = q.deposits.length ? q.deposits : [null];
            return rows.map((d, i) => (
              <tr key={q.quarter + "-" + i}>
                {i === 0 && <td className={cell} rowSpan={rows.length}>Q{q.quarter}</td>}
                {i === 0 && <td className={cell + " text-right"} rowSpan={rows.length}>{rs(q.tax_deducted)}</td>}
                {i === 0 && <td className={cell + " text-right"} rowSpan={rows.length}>{rs(q.tax_on_challans)}</td>}
                <td className={cell}>{d?.bsr_code ?? (Number(q.tax_deducted) > 0 ? "Not recorded" : "")}</td>
                <td className={cell}>{d ? day(d.paid_on) : ""}</td>
                <td className={cell}>{d?.serial_no ?? ""}</td>
                <td className={cell + " text-right"}>{d ? rs(d.amount) : ""}</td>
              </tr>
            ));
          })}
          <tr><th className={cell}>Total</th><th className={cell + " text-right"}>{rs(tot)}</th><th className={cell + " text-right"}>{rs(dep)}</th><td className={cell} colSpan={4} /></tr>
        </tbody>
      </table>
      {Math.abs(tot - dep) > 0.005 && <p className="mt-2 text-[12px] text-red-700 print:text-black">Tax deposited differs from tax deducted by {rs(tot - dep)}. Put the people on their challans before printing.</p>}
    </>
  );
}
