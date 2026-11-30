import { fmtDate } from "@/lib/format";
import { inr } from "@/lib/payroll";
import { sepKindLabel } from "@/lib/flow";
import { PrintButton } from "@/components/people/print-button";

type Line = { kind: string; label: string; amount: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function Statement({ f, earn, ded }: { f: any; earn: Line[]; ded: Line[] }) {
  const e = f.employee;
  const s = f.separation;
  return (
    <div className="min-h-dvh bg-white text-black">
      <div className="mx-auto flex max-w-[800px] items-center gap-3 px-6 pt-5 print:hidden"><PrintButton /></div>
      <article className="mx-auto max-w-[800px] px-6 py-8 text-[13.5px] print:px-0 print:py-0">
        <header className="mb-4 flex items-end justify-between border-b border-black pb-3">
          <p className="text-[20px] font-semibold">{f.org}</p>
          <p className="text-[14px]">Full and final settlement</p>
        </header>
        {f.status !== "approved" && f.status !== "paid" && <p className="mb-3 border border-black px-2 py-1 text-[12px]">Draft: this settlement is not approved yet.</p>}
        <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-1">
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Employee</dt><dd>{e.name} ({e.code})</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Designation</dt><dd>{e.designation ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Department</dt><dd>{e.department ?? ""}</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Date of joining</dt><dd>{e.joined ? fmtDate(e.joined) : ""}</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Kind of exit</dt><dd>{sepKindLabel(s.kind)}</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Last working day</dt><dd>{fmtDate(s.last_working_day)}</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Notice period</dt><dd>{s.notice_days} days{s.shortfall > 0 ? `, short by ${s.shortfall}` : ""}</dd></div>
          <div className="flex gap-2"><dt className="w-36 text-gray-600">Settlement no.</dt><dd>{f.id}</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-6">
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left"><th className="py-1">Payable to the employee</th><th className="py-1 text-right">Rs</th></tr></thead>
            <tbody>{earn.length ? earn.map((l, i) => <tr key={i}><td className="py-0.5 pr-2">{l.label}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>) : <tr><td className="py-0.5">None</td><td /></tr>}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1">Total</td><td className="py-1 text-right tabular-nums">{inr(f.total_earning)}</td></tr></tfoot>
          </table>
          <table className="w-full border-collapse">
            <thead><tr className="border-y border-black text-left"><th className="py-1">Recovered from the employee</th><th className="py-1 text-right">Rs</th></tr></thead>
            <tbody>{ded.length ? ded.map((l, i) => <tr key={i}><td className="py-0.5 pr-2">{l.label}</td><td className="py-0.5 text-right tabular-nums">{inr(l.amount)}</td></tr>) : <tr><td className="py-0.5">None</td><td /></tr>}</tbody>
            <tfoot><tr className="border-t border-black font-semibold"><td className="py-1">Total</td><td className="py-1 text-right tabular-nums">{inr(f.total_deduction)}</td></tr></tfoot>
          </table>
        </div>
        <p className="mt-5 border-y border-black py-2 text-[16px] font-semibold">
          {Number(f.net) >= 0 ? `Net payable to the employee: Rs ${inr(f.net)}` : `Net recoverable from the employee: Rs ${inr(Math.abs(Number(f.net)))}`}
        </p>
        <p className="mt-3 text-[12px] text-gray-700">Salary for the last month is paid through payroll and is not part of this statement. {f.payment_ref ? `Paid: ${f.payment_ref}.` : ""}</p>
        <div className="mt-12 grid grid-cols-3 gap-6 text-[12px]">
          <div className="border-t border-black pt-1">Prepared by (Payroll)</div>
          <div className="border-t border-black pt-1">Approved by (HR Head)</div>
          <div className="border-t border-black pt-1">Received by (Employee)</div>
        </div>
        <footer className="mt-8 text-[11px] text-gray-500">Computer-generated statement. Powered by Eternity.</footer>
      </article>
    </div>
  );
}
